import { defineConfig } from 'vitepress'

const project = 'https://github.com/CosmicWalter/xiaomusic'
const base = '/xiaomusic/'

export default defineConfig({
  lang: 'zh-CN',
  title: 'XiaoMusic',
  description: '由 CosmicWalter 维护的 XiaoMusic Web 界面与使用文档',
  base,
  srcExclude: ['issues/**'],
  sitemap: {
    hostname: 'https://cosmicwalter.github.io',
    transformItems: items => items.map(item => ({ ...item, url: base + item.url })),
  },
  themeConfig: {
    nav: [
      { text: '新版界面', link: '/' },
      { text: '使用指南', link: '/guide' },
      { text: '常见问题', link: '/faq' },
      { text: '更新记录', link: '/changes' },
    ],
    socialLinks: [{ icon: 'github', link: project }],
    sidebar: [{
      text: 'XiaoMusic 文档',
      items: [
        { text: '使用指南', link: '/guide' },
        { text: '常见问题', link: '/faq' },
        { text: '更新记录', link: '/changes' },
      ],
    }],
    footer: {
      message: '基于 <a href="https://github.com/hanxi/xiaomusic">hanxi/xiaomusic</a>，采用 MIT 许可证。',
      copyright: '由 CosmicWalter 维护的社区 fork。',
    },
    search: { provider: 'local' },
  },
})
