"""系统管理路由"""

import asyncio
import base64
import io
import json
import os
import shutil
import tempfile
import time
from dataclasses import (
    asdict,
)

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
)
from fastapi.openapi.docs import (
    get_redoc_html,
    get_swagger_ui_html,
)
from fastapi.openapi.utils import (
    get_openapi,
)
from fastapi.responses import (
    FileResponse,
)
from qrcode.main import QRCode
from starlette.background import (
    BackgroundTask,
)

from xiaomusic import (
    __version__,
)
from xiaomusic.api.dependencies import (
    config,
    log,
    verification,
    xiaomusic,
)
from xiaomusic.qrcode_login import MiJiaAPI
from xiaomusic.utils.system_utils import (
    deepcopy_data_no_sensitive_info,
    get_latest_version,
    restart_xiaomusic,
    update_version,
)

router = APIRouter(dependencies=[Depends(verification)])
auth_data_path = config.conf_path if config.conf_path else None
mi_jia_api = MiJiaAPI(auth_data_path=auth_data_path)


def static_page(page: str):
    folder = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
    return os.path.join(folder, "static", page)


@router.get("/index.html", include_in_schema=False)
@router.get("/")
async def read_index():
    page = static_page("music-ui/index.html")
    return FileResponse(
        page if os.path.isfile(page) else static_page("index.html"),
        headers={"Cache-Control": "no-cache"},
    )


@router.get("/classic", include_in_schema=False)
async def classic_index():
    return FileResponse(static_page("index.html"))


_qr_state = "idle"
_qr_deadline = 0.0
_qr_image = ""
_qr_lock = asyncio.Lock()


@router.get("/api/ui/session")
async def ui_session():
    state = _qr_state
    if state == "pending" and time.monotonic() >= _qr_deadline:
        state = "expired"
    configured = bool(getattr(xiaomusic.auth_manager, "mina_service", None))
    return {"state": state, "speaker_session": configured}


@router.get("/api/get_qrcode")
async def get_qrcode():
    """Start a single local Xiaomi authorization attempt."""
    global _qr_state, _qr_deadline, _qr_image
    async with _qr_lock:
        if _qr_state == "pending":
            if time.monotonic() >= _qr_deadline:
                return {"success": False, "message": "上一张二维码正在结束，请稍后重试"}
            return {
                "success": True,
                "qrcode_url": _qr_image,
                "expire_seconds": max(1, int(_qr_deadline - time.monotonic())),
            }
        try:
            data = await asyncio.to_thread(mi_jia_api.get_qrcode)
            if data is False:
                _qr_state = "success"
                return {"success": True, "already_logged_in": True, "qrcode_url": ""}
            image = data.get("qr")
            if not image:
                qr = QRCode(version=1, box_size=8, border=2)
                qr.add_data(data["loginUrl"])
                qr.make(fit=True)
                buf = io.BytesIO()
                qr.make_image(fill_color="black", back_color="white").save(buf, "PNG")
                image = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
            _qr_image = image
            _qr_deadline = time.monotonic() + config.qrcode_timeout
            _qr_state = "pending"
            asyncio.create_task(get_logint_status(data["lp"]))
            return {"success": True, "qrcode_url": image, "expire_seconds": config.qrcode_timeout}
        except Exception as error:
            _qr_state = "failed"
            log.warning("Failed to create Xiaomi QR code (%s)", type(error).__name__)
            return {"success": False, "message": "无法获取小米登录二维码"}


async def get_logint_status(status_url: str):
    global _qr_state, _qr_image
    try:
        await asyncio.to_thread(mi_jia_api.get_logint_status, status_url)
        _qr_state = "success"
    except Exception as error:
        _qr_state = "expired" if time.monotonic() >= _qr_deadline or str(error) == "超时，请重试" else "failed"
        log.warning("Xiaomi QR authorization ended (%s)", type(error).__name__)
    finally:
        _qr_image = ""


@router.get("/getversion")
def getversion():
    """获取版本"""
    log.debug("getversion %s", __version__)
    return {"version": __version__}


@router.get("/getsetting")
async def getsetting(need_device_list: bool = False):
    """获取设置"""
    config_data = xiaomusic.getconfig()
    data = asdict(config_data)
    data["password"] = "******"
    data["httpauth_password"] = "******"
    if need_device_list:
        device_list = await xiaomusic.getalldevices()
        log.info(f"getsetting device_list: {device_list}")
        data["device_list"] = device_list
    return data


@router.post("/savesetting")
async def savesetting(request: Request):
    """保存设置"""
    try:
        data_json = await request.body()
        data = json.loads(data_json.decode("utf-8"))
        debug_data = deepcopy_data_no_sensitive_info(data)
        log.info(f"saveconfig: {debug_data}")
        config_obj = xiaomusic.getconfig()
        if data.get("password") == "******" or data.get("password", "") == "":
            data["password"] = config_obj.password
        if (
            data.get("httpauth_password") == "******"
            or data.get("httpauth_password", "") == ""
        ):
            data["httpauth_password"] = config_obj.httpauth_password
        await xiaomusic.saveconfig(data)

        # 重置 HTTP 服务器配置
        from xiaomusic.api.app import app
        from xiaomusic.api.dependencies import reset_http_server

        reset_http_server(app)

        return "save success"
    except json.JSONDecodeError as err:
        raise HTTPException(status_code=400, detail="Invalid JSON") from err


@router.post("/api/system/modifiysetting")
async def modifiysetting(request: Request):
    """修改部分设置"""
    try:
        data_json = await request.body()
        data = json.loads(data_json.decode("utf-8"))
        debug_data = deepcopy_data_no_sensitive_info(data)
        log.info(f"modifiysetting: {debug_data}")

        config_obj = xiaomusic.getconfig()

        # 处理密码字段，如果是 ****** 或空字符串则保持原值
        if "password" in data and (
            data["password"] == "******" or data["password"] == ""
        ):
            data["password"] = config_obj.password
        if "httpauth_password" in data and (
            data["httpauth_password"] == "******" or data["httpauth_password"] == ""
        ):
            data["httpauth_password"] = config_obj.httpauth_password

        # 检查是否有HTTP服务器相关配置被修改
        has_http_config_changed = any(
            config_obj.is_http_server_config(key) for key in data.keys()
        )

        # 更新配置
        config_obj.update_config(data)

        # 如果有HTTP配置变更，重置HTTP服务器
        if has_http_config_changed:
            from xiaomusic.api.app import app
            from xiaomusic.api.dependencies import reset_http_server

            reset_http_server(app)
            log.info("HTTP server configuration has been reset")

        # 保存配置到文件
        xiaomusic.save_cur_config()

        return {"success": True, "message": "Configuration updated successfully"}
    except json.JSONDecodeError as err:
        raise HTTPException(status_code=400, detail="Invalid JSON") from err
    except Exception as err:
        log.error(f"Error updating configuration: {err}")
        raise HTTPException(status_code=500, detail=str(err)) from err


@router.get("/api/ui/log")
def ui_log():
    """Return the last nonempty log lines without copying the full file."""
    try:
        with open(config.log_file, "rb") as source:
            source.seek(0, os.SEEK_END)
            size = source.tell()
            source.seek(max(0, size - 32768))
            tail = source.read().decode("utf-8", errors="replace").splitlines()
        return {"lines": tail[-120:]}
    except FileNotFoundError:
        return {"lines": []}


@router.get("/downloadlog")
def downloadlog():
    """下载日志"""
    file_path = config.log_file
    if os.path.exists(file_path):
        # 创建一个临时文件来保存日志的快照
        temp_file = tempfile.NamedTemporaryFile(delete=False)
        try:
            with open(file_path, "rb") as f:
                shutil.copyfileobj(f, temp_file)
            temp_file.close()

            # 使用BackgroundTask在响应发送完毕后删除临时文件
            def cleanup_temp_file(tmp_file_path):
                os.remove(tmp_file_path)

            background_task = BackgroundTask(cleanup_temp_file, temp_file.name)
            return FileResponse(
                temp_file.name,
                media_type="text/plain",
                filename="xiaomusic.txt",
                background=background_task,
            )
        except Exception as e:
            os.remove(temp_file.name)
            raise HTTPException(
                status_code=500, detail="Error capturing log file"
            ) from e
    else:
        return {"message": "File not found."}


@router.get("/api/debug/simulate_token_expire")
async def simulate_token_expire():
    """模拟 token 过期（调试用）

    访问 http://IP:PORT/api/debug/simulate_token_expire 即可触发，
    模拟小米服务器端 serviceToken 过期后 mi_request 内部的行为：
    1. 清空内存 token (self.token = None)
    2. 删除 .mi.token 文件
    """
    auth = xiaomusic.auth_manager

    if auth.mina_service is None:
        return {"ret": "FAIL", "msg": "mina_service 为空，请先正常启动并登录"}

    if auth.mina_service.account and auth.mina_service.account.token:
        old_keys = list(auth.mina_service.account.token.keys())
    else:
        old_keys = []

    auth.mina_service.account.token = None

    token_file = os.path.join(auth.config.conf_path, ".mi.token")
    token_deleted = False
    if os.path.exists(token_file):
        os.remove(token_file)
        token_deleted = True

    return {
        "ret": "OK",
        "msg": "已模拟 token 过期",
        "old_token_keys": old_keys,
        "token_now": "None",
        "mi_token_file_deleted": token_deleted,
        "hint": "现在去网页看设备列表，观察日志中的 [AUTH] 输出",
    }


@router.get("/latestversion")
async def latest_version():
    """获取最新版本"""
    version = await get_latest_version("xiaomusic")
    if version:
        return {"ret": "OK", "version": version}
    else:
        return {"ret": "Fetch version failed"}


@router.post("/updateversion")
async def updateversion(version: str = "", lite: bool = True):
    """更新版本"""
    import asyncio

    ret = await update_version(version, lite)
    if ret != "OK":
        return {"ret": ret}

    asyncio.create_task(restart_xiaomusic())
    return {"ret": "OK"}


@router.get("/docs", include_in_schema=False)
async def get_swagger_documentation():
    """Swagger 文档"""
    return get_swagger_ui_html(openapi_url="/openapi.json", title="docs")


@router.get("/redoc", include_in_schema=False)
async def get_redoc_documentation():
    """ReDoc 文档"""
    return get_redoc_html(openapi_url="/openapi.json", title="docs")


@router.get("/openapi.json", include_in_schema=False)
async def openapi():
    """OpenAPI 规范"""
    from xiaomusic.api.app import app

    return get_openapi(title=app.title, version=app.version, routes=app.routes)
