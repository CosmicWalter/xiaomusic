# 使用指南

## 打开新版界面

新版前端随 [本 fork 的源码](https://github.com/CosmicWalter/xiaomusic) 一起提供。部署好该版本后，从浏览器打开 XiaoMusic 服务的首页 `/`。系统会优先选择已配置的小爱音箱，也可以通过页面上的设备菜单切到本机浏览器。

1. 在「设置 → 小米账号」中完成扫码或账号授权。
2. 在「设置 → 音箱」中搜索并保存要控制的小爱设备。
3. 从「曲库」或「歌单」点选歌曲。选中「本机浏览器」时，声音在打开页面的手机或电脑上播放。

「设置」还提供音源插件、下载任务、日志和版本信息。需要原来的操作界面时，可打开同一服务地址下的 `/classic`。

## 从源码构建前端

在 fork 仓库根目录运行以下命令：

```sh
npm --prefix web ci
npm --prefix web run build
```

产物位于 `xiaomusic/static/music-ui`，由 XiaoMusic 服务同源提供。更新 NAS 上的部署时，备份设置和登录数据，沿用原音乐目录，并验证首页、接口、音频播放和音箱连接。上游容器和 PyPI 软件包的安装方法可在 [上游仓库](https://github.com/hanxi/xiaomusic) 查阅。
