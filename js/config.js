// 站点配置。留空 = 演示模式（内置示例图片，不能登录 / 投稿）。
// 部署到 GitHub Pages 时，可以不改这个文件：在仓库 Settings → Secrets and variables → Actions → Variables
// 里添加 SUPABASE_URL、SUPABASE_KEY（可选 SITE_NAME），工作流会自动生成这个文件。
// SUPABASE_KEY 填 Project API keys 里的 anon / publishable key（可公开），千万不要填 service_role / secret key。
window.APP_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_KEY: "",
  SITE_NAME: "Aurora 壁纸",
  REPO_URL: "",
};
