// =====================================================================
// 开源小系统 01 · Aurora 壁纸
// 纯前端 + Supabase。未配置 Supabase 时自动进入演示模式。
// =====================================================================
const CFG = window.APP_CONFIG || {};
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm";
const PAGE = 24;
const CATEGORIES = [
  ["", "全部"], ["scenery", "风景"], ["city", "城市"], ["minimal", "极简"], ["anime", "动漫"],
  ["space", "太空"], ["animal", "动物"], ["abstract", "抽象"], ["other", "其他"],
];
const CAT_NAME = Object.fromEntries(CATEGORIES);

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  q: "", category: "", shape: "", sort: "created_at", view: "all",
  page: 0, done: false, loading: false, items: [],
  user: null, isAdmin: false, favs: new Set(), lb: -1,
};
let api;
let reqToken = 0;

// ---------------------------------------------------------------------
// 数据层：演示模式
// ---------------------------------------------------------------------
function demoApi() {
  const all = (window.DEMO_WALLPAPERS || []).map((w) => ({ ...w, status: "approved" }));
  const KEY = "aurora-demo-favs";
  let favs;
  try { favs = new Set(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch { favs = new Set(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...favs])); } catch {} };
  return {
    demo: true,
    async list({ q, category, shape, sort, view, page }) {
      await sleep(200);
      let r = all;
      if (view === "favorites") r = r.filter((w) => favs.has(w.id));
      if (view === "mine") r = [];
      if (category) r = r.filter((w) => w.category === category);
      if (shape === "4k") r = r.filter((w) => Math.max(w.width, w.height) >= 3840);
      else if (shape === "landscape") r = r.filter((w) => w.width >= w.height);
      else if (shape === "portrait") r = r.filter((w) => w.width < w.height);
      if (q) {
        const s = q.toLowerCase();
        r = r.filter((w) => w.title.toLowerCase().includes(s) || w.tags.some((t) => t.toLowerCase().includes(s)));
      }
      r = [...r].sort((a, b) => sort === "created_at" ? b.created_at.localeCompare(a.created_at) : b[sort] - a[sort]);
      return r.slice(page * PAGE, (page + 1) * PAGE);
    },
    async count() { return all.length; },
    async currentUser() { return null; },
    onAuth() {},
    async favIds() { return new Set(favs); },
    async setFav(w, on) { on ? favs.add(w.id) : favs.delete(w.id); save(); },
    async countDownload() {},
  };
}

// ---------------------------------------------------------------------
// 数据层：Supabase
// ---------------------------------------------------------------------
function supabaseApi(sb) {
  const T = "wallpapers";
  const check = ({ data, error, count }) => { if (error) throw error; return count ?? data; };
  const uid = async () => (await sb.auth.getSession()).data.session?.user?.id;
  return {
    demo: false,
    async list({ q, category, shape, sort, view, page }) {
      const from = page * PAGE, to = from + PAGE - 1;
      if (view === "favorites") {
        const rows = check(await sb.from("favorites").select("created_at, w:wallpapers(*)")
          .eq("user_id", await uid()).order("created_at", { ascending: false }).range(from, to));
        return rows.map((r) => r.w).filter(Boolean);
      }
      let qb = sb.from(T).select("*");
      qb = view === "mine" ? qb.eq("uploader", await uid()) : qb.eq("status", "approved");
      if (category) qb = qb.eq("category", category);
      if (shape === "4k") qb = qb.eq("is_4k", true);
      else if (shape) qb = qb.eq("orientation", shape);
      const s = (q || "").replace(/[,()%*{}"\\:]/g, " ").trim();
      if (s) qb = qb.or(`title.ilike.*${s}*,tags.cs.{"${s}"}`);
      return check(await qb.order(sort, { ascending: false }).order("id").range(from, to));
    },
    async count() {
      return check(await sb.from(T).select("id", { count: "exact", head: true }).eq("status", "approved"));
    },
    async currentUser() { return (await sb.auth.getSession()).data.session?.user || null; },
    onAuth(cb) { sb.auth.onAuthStateChange((_e, s) => cb(s?.user || null)); },
    async signIn(email) {
      check(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } }));
    },
    async signOut() { await sb.auth.signOut(); },
    async isAdmin(id) {
      return !!check(await sb.from("admins").select("user_id").eq("user_id", id).maybeSingle());
    },
    async favIds(id) {
      return new Set(check(await sb.from("favorites").select("wallpaper_id").eq("user_id", id)).map((r) => r.wallpaper_id));
    },
    async setFav(w, on) {
      if (on) check(await sb.from("favorites").insert({ wallpaper_id: w.id }));
      else check(await sb.from("favorites").delete().eq("wallpaper_id", w.id).eq("user_id", await uid()));
    },
    async countDownload(w) { await sb.rpc("increment_download", { wid: w.id }); },
    async upload({ file, thumb, title, category, tags, width, height }, autoApprove) {
      const user = await uid();
      const id = crypto.randomUUID();
      const ext = { "image/png": "png", "image/webp": "webp" }[file.type] || "jpg";
      const bucket = sb.storage.from("wallpapers");
      const put = async (path, body, type) => {
        check(await bucket.upload(path, body, { contentType: type, cacheControl: "31536000" }));
        return bucket.getPublicUrl(path).data.publicUrl;
      };
      const url = await put(`${user}/${id}.${ext}`, file, file.type);
      const thumbExt = thumb.type === "image/webp" ? "webp" : "jpg";
      const thumb_url = await put(`${user}/${id}_thumb.${thumbExt}`, thumb, thumb.type);
      const row = check(await sb.from(T).insert({ title, category, tags, width, height, url, thumb_url }).select().single());
      if (autoApprove) await this.setStatus(row.id, "approved");
      return row;
    },
    async pending() {
      return check(await sb.from(T).select("*").eq("status", "pending").order("created_at", { ascending: true }).limit(100));
    },
    async setStatus(id, status) { check(await sb.from(T).update({ status }).eq("id", id)); },
  };
}

// ---------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------
let toastTimer;
function toast(msg, ms = 2400) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), ms);
}
function resLabel(w) {
  const m = Math.max(w.width, w.height);
  return m >= 7680 ? "8K" : m >= 3840 ? "4K" : m >= 2560 ? "2K" : m >= 1920 ? "1080P" : `${w.width}×${w.height}`;
}
const fmtNum = (n) => (n >= 10000 ? (n / 10000).toFixed(1) + "万" : String(n ?? 0));
const show = (el, on = true) => el.classList.toggle("hidden", !on);
function openModal(id) { show($(id)); document.body.style.overflow = "hidden"; }
function closeModal(el) { show(el, false); if ($("#lightbox").classList.contains("hidden")) document.body.style.overflow = ""; }
function needLogin() {
  if (api.demo) { toast("演示模式不支持登录，请按 README 配置 Supabase"); return true; }
  if (!state.user) { openModal("#loginModal"); return true; }
  return false;
}

// ---------------------------------------------------------------------
// 瀑布流（按图片真实宽高比放进最矮的一列，滚动加载不会乱序重排）
// ---------------------------------------------------------------------
const grid = $("#grid");
let cols = [], colH = [], colN = 0;
const colCount = () => { const w = innerWidth; return w >= 1800 ? 5 : w >= 1280 ? 4 : w >= 900 ? 3 : 2; };
function resetCols() {
  colN = colCount();
  grid.innerHTML = "";
  cols = Array.from({ length: colN }, () => grid.appendChild(Object.assign(document.createElement("div"), { className: "col" })));
  colH = Array(colN).fill(0);
}
function card(w, idx) {
  const el = document.createElement("div");
  el.className = "card";
  el.style.aspectRatio = `${w.width} / ${w.height}`;
  el.style.animationDelay = `${(idx % PAGE) * 25}ms`;
  el.innerHTML = `<div class="ph"></div><img loading="lazy" alt="" /><span class="res"></span><div class="ov"><b></b><small></small></div>`;
  const img = el.querySelector("img");
  img.alt = w.title;
  img.onload = () => { img.classList.add("loaded"); el.querySelector(".ph")?.remove(); };
  img.src = w.thumb_url;
  const res = el.querySelector(".res");
  res.textContent = resLabel(w);
  if (Math.max(w.width, w.height) >= 3840) res.classList.add("k4");
  el.querySelector("b").textContent = w.title;
  el.querySelector("small").textContent = `↓ ${fmtNum(w.downloads)}  ♥ ${fmtNum(w.likes)}`;
  if (w.status && w.status !== "approved") {
    const tag = document.createElement("span");
    tag.className = "status-tag";
    tag.textContent = w.status === "pending" ? "审核中" : "未通过";
    el.appendChild(tag);
  }
  el.addEventListener("click", () => openLightbox(idx));
  return el;
}
function place(w, idx) {
  const i = colH.indexOf(Math.min(...colH));
  cols[i].appendChild(card(w, idx));
  colH[i] += w.height / w.width + 0.05;
}

// ---------------------------------------------------------------------
// 加载
// ---------------------------------------------------------------------
async function reload() {
  reqToken++;
  Object.assign(state, { page: 0, done: false, loading: false, items: [] });
  resetCols();
  show($("#empty"), false);
  const vt = $("#viewTitle");
  show(vt, state.view !== "all");
  vt.querySelector("span").textContent = state.view === "favorites" ? "我的收藏" : "我的投稿";
  await loadMore();
}
async function loadMore() {
  if (!api || state.loading || state.done) return; // Supabase SDK 还在加载时不要抢跑
  const token = reqToken;
  state.loading = true;
  show($("#loader"));
  try {
    const rows = await api.list({ ...state });
    if (token !== reqToken) return;
    for (const w of rows) { state.items.push(w); place(w, state.items.length - 1); }
    state.page++;
    if (rows.length < PAGE) state.done = true;
  } catch (e) {
    if (token !== reqToken) return;
    state.done = true;
    toast("加载失败：" + (e.message || e));
  } finally {
    if (token === reqToken) {
      state.loading = false;
      show($("#loader"), !state.done);
      show($("#empty"), state.done && state.items.length === 0);
      // 加载完如果还没填满屏幕，继续加载
      if (!state.done && $("#sentinel").getBoundingClientRect().top < innerHeight + 800) loadMore();
    }
  }
}
new IntersectionObserver((es) => es[0].isIntersecting && loadMore(), { rootMargin: "800px" }).observe($("#sentinel"));

let resizeTimer;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (colCount() === colN) return;
    resetCols();
    state.items.forEach(place);
  }, 150);
});

// ---------------------------------------------------------------------
// 大图预览
// ---------------------------------------------------------------------
const lb = $("#lightbox"), lbImg = $("#lbImg");
function openLightbox(i) {
  const w = state.items[i];
  if (!w) return;
  state.lb = i;
  show(lb);
  document.body.style.overflow = "hidden";
  lbImg.src = w.thumb_url;
  lbImg.alt = w.title;
  lbImg.classList.add("blur");
  show($("#lbSpin"));
  const full = new Image();
  full.onload = () => { if (state.lb === i) { lbImg.src = full.src; lbImg.classList.remove("blur"); show($("#lbSpin"), false); } };
  full.onerror = () => { if (state.lb === i) show($("#lbSpin"), false); };
  full.src = w.url;
  renderLbInfo();
  show($("#lbPrev"), i > 0);
  show($("#lbNext"), i < state.items.length - 1 || !state.done);
}
function renderLbInfo() {
  const w = state.items[state.lb];
  $("#lbTitle").textContent = w.title;
  const meta = $("#lbMeta");
  meta.innerHTML = "";
  const rows = [
    ["分辨率", `${w.width} × ${w.height}（${resLabel(w)}）`],
    ["方向", w.width >= w.height ? "横屏 · 电脑" : "竖屏 · 手机"],
    ["分类", CAT_NAME[w.category] || w.category],
    ["下载", fmtNum(w.downloads)],
    ["收藏", fmtNum(w.likes)],
    ["上架", (w.created_at || "").slice(0, 10)],
  ];
  for (const [k, v] of rows) {
    meta.append(Object.assign(document.createElement("span"), { textContent: k }));
    meta.append(Object.assign(document.createElement("b"), { textContent: v }));
  }
  const tags = $("#lbTags");
  tags.innerHTML = "";
  for (const t of w.tags || []) {
    const b = Object.assign(document.createElement("button"), { textContent: "#" + t });
    b.onclick = () => { closeLightbox(); $("#searchInput").value = t; state.q = t; reload(); };
    tags.append(b);
  }
  const on = state.favs.has(w.id);
  $("#lbFav").classList.toggle("on", on);
  $("#lbFav").textContent = on ? "♥ 已收藏" : "♡ 收藏";
}
function closeLightbox() {
  show(lb, false);
  state.lb = -1;
  lbImg.removeAttribute("src");
  document.body.style.overflow = "";
}
async function stepLightbox(d) {
  const n = state.lb + d;
  if (n >= state.items.length && !state.done) await loadMore();
  if (n >= 0 && n < state.items.length) openLightbox(n);
}
$("#lbPrev").onclick = () => stepLightbox(-1);
$("#lbNext").onclick = () => stepLightbox(1);
lb.addEventListener("click", (e) => { if (e.target === lb || e.target.classList.contains("lb-stage") || e.target.closest("[data-close]")) closeLightbox(); });
addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    const m = document.querySelector(".modal:not(.hidden)");
    if (m) return closeModal(m);
    if (state.lb >= 0) closeLightbox();
  }
  if (state.lb < 0 || document.activeElement?.tagName === "INPUT") return;
  if (e.key === "ArrowLeft") stepLightbox(-1);
  if (e.key === "ArrowRight") stepLightbox(1);
});

$("#lbDownload").onclick = async () => {
  const w = state.items[state.lb];
  const btn = $("#lbDownload");
  btn.disabled = true;
  btn.textContent = "下载中…";
  try {
    const res = await fetch(w.url);
    if (!res.ok) throw new Error(res.status);
    const blob = await res.blob();
    const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${w.title.replace(/[\\/:*?"<>|]/g, "_")}-${w.width}x${w.height}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch {
    window.open(w.url, "_blank", "noopener");
  } finally {
    btn.disabled = false;
    btn.textContent = "下载原图";
  }
  api.countDownload(w).catch(() => {});
  w.downloads = (w.downloads || 0) + 1;
  if (state.items[state.lb] === w) renderLbInfo();
};
$("#lbFav").onclick = async () => {
  const w = state.items[state.lb];
  if (!api.demo && needLogin()) return;
  const on = !state.favs.has(w.id);
  try {
    await api.setFav(w, on);
    on ? state.favs.add(w.id) : state.favs.delete(w.id);
    w.likes = Math.max(0, (w.likes || 0) + (on ? 1 : -1));
    renderLbInfo();
    toast(on ? "已加入收藏" : "已取消收藏");
  } catch (e) { toast("操作失败：" + e.message); }
};
$("#lbCopy").onclick = async () => {
  const w = state.items[state.lb];
  try { await navigator.clipboard.writeText(w.url); toast("原图链接已复制"); }
  catch { prompt("复制下面的链接", w.url); }
};

// ---------------------------------------------------------------------
// 筛选 / 搜索
// ---------------------------------------------------------------------
function renderChips() {
  const box = $("#categoryChips");
  box.innerHTML = "";
  for (const [k, name] of CATEGORIES) {
    const b = Object.assign(document.createElement("button"), { className: "chip" + (state.category === k ? " active" : ""), textContent: name });
    b.onclick = () => { state.category = k; renderChips(); reload(); };
    box.append(b);
  }
}
$("#shapeSeg").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  $("#shapeSeg").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
  state.shape = b.dataset.shape;
  reload();
});
$("#sortSelect").onchange = (e) => { state.sort = e.target.value; reload(); };
let searchTimer;
$("#searchInput").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.q = e.target.value.trim(); reload(); }, 350);
});
$("#searchForm").onsubmit = (e) => { e.preventDefault(); clearTimeout(searchTimer); state.q = $("#searchInput").value.trim(); reload(); };
function setView(v) { state.view = v; show($("#userMenu"), false); scrollTo({ top: 0 }); reload(); }
$("#backAll").onclick = () => setView("all");

// ---------------------------------------------------------------------
// 登录 / 用户
// ---------------------------------------------------------------------
async function applyUser(user) {
  state.user = user;
  show($("#loginBtn"), !user);
  show($("#userBox"), !!user);
  if (user) {
    $("#avatarBtn").textContent = (user.email || "?")[0].toUpperCase();
    $("#userEmail").textContent = user.email;
    try {
      [state.isAdmin, state.favs] = await Promise.all([api.isAdmin(user.id), api.favIds(user.id)]);
    } catch { state.isAdmin = false; }
  } else {
    state.isAdmin = false;
    state.favs = api.demo ? await api.favIds() : new Set();
    if (state.view !== "all" && !api.demo) setView("all");
  }
  show($("#adminBtn"), state.isAdmin);
  if (state.isAdmin) refreshPendingBadge();
}
$("#loginBtn").onclick = () => { if (!needLogin()) openModal("#loginModal"); };
$("#loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("button");
  btn.disabled = true;
  try {
    await api.signIn($("#loginEmail").value.trim());
    closeModal($("#loginModal"));
    toast("登录链接已发送，请去邮箱点击链接", 4000);
  } catch (err) { toast("发送失败：" + err.message, 4000); }
  finally { btn.disabled = false; }
};
$("#avatarBtn").onclick = (e) => { e.stopPropagation(); $("#userMenu").classList.toggle("hidden"); };
document.addEventListener("click", (e) => { if (!e.target.closest("#userBox")) show($("#userMenu"), false); });
$("#userMenu").addEventListener("click", (e) => { const v = e.target.dataset.view; if (v) setView(v); });
$("#logoutBtn").onclick = async () => { await api.signOut(); toast("已退出登录"); };
document.querySelectorAll(".modal").forEach((m) => m.addEventListener("click", (e) => {
  if (e.target === m || e.target.closest("[data-close]")) closeModal(m);
}));

// ---------------------------------------------------------------------
// 投稿
// ---------------------------------------------------------------------
let picked = null;
$("#upCategory").innerHTML = CATEGORIES.filter(([k]) => k).map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
$("#uploadBtn").onclick = () => { if (!needLogin()) openModal("#uploadModal"); };
const drop = $("#drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) pickFile(e.dataTransfer.files[0]); });
$("#fileInput").onchange = (e) => e.target.files[0] && pickFile(e.target.files[0]);

async function pickFile(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return toast("只支持 JPG / PNG / WebP");
  if (file.size > 20 * 1024 * 1024) return toast("图片不能超过 20MB");
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return toast("无法读取这张图片");
  if (Math.max(bmp.width, bmp.height) < 1280) return toast(`分辨率太低（${bmp.width}×${bmp.height}），至少 1280px`);
  // 前端生成 600px 宽缩略图，列表只加载缩略图，省流量也更快
  const tw = 600, th = Math.round((600 * bmp.height) / bmp.width);
  const canvas = Object.assign(document.createElement("canvas"), { width: tw, height: th });
  canvas.getContext("2d").drawImage(bmp, 0, 0, tw, th);
  let thumb = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.82));
  if (!thumb || thumb.type !== "image/webp") thumb = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  picked = { file, thumb, width: bmp.width, height: bmp.height };
  const pv = $("#dropPreview");
  pv.src = URL.createObjectURL(thumb);
  show(pv);
  $("#dropText").innerHTML = "";
  if (!$("#upTitle").value) $("#upTitle").value = file.name.replace(/\.[^.]+$/, "").slice(0, 60);
}
$("#uploadForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!picked) return toast("请先选择图片");
  const btn = $("#upSubmit");
  btn.disabled = true;
  btn.textContent = "上传中…";
  try {
    const tags = $("#upTags").value.split(/[,，\s]+/).map((t) => t.trim()).filter(Boolean).slice(0, 8);
    await api.upload({ ...picked, title: $("#upTitle").value.trim(), category: $("#upCategory").value, tags }, state.isAdmin);
    toast(state.isAdmin ? "上传成功，已直接上架" : "提交成功，审核通过后会出现在首页", 3500);
    e.target.reset();
    picked = null;
    show($("#dropPreview"), false);
    $("#dropText").innerHTML = "点击或拖拽图片到这里<br /><small>JPG / PNG / WebP，≤ 20MB，建议 ≥ 1920px</small>";
    closeModal($("#uploadModal"));
    if (state.isAdmin) reload();
  } catch (err) { toast("上传失败：" + err.message, 4000); }
  finally { btn.disabled = false; btn.textContent = "提交审核"; }
};

// ---------------------------------------------------------------------
// 审核（仅管理员）
// ---------------------------------------------------------------------
async function refreshPendingBadge() {
  const n = (await api.pending().catch(() => [])).length;
  $("#pendingBadge").textContent = n;
  show($("#pendingBadge"), n > 0);
}
$("#adminBtn").onclick = async () => {
  openModal("#adminModal");
  const list = $("#reviewList");
  list.innerHTML = '<p class="muted">加载中…</p>';
  const rows = await api.pending().catch((e) => { toast(e.message); return []; });
  list.innerHTML = rows.length ? "" : '<p class="muted">没有待审核的投稿 🎉</p>';
  for (const w of rows) {
    const el = document.createElement("div");
    el.className = "review";
    el.innerHTML = `<a target="_blank" rel="noopener"><img alt="" /></a><div><b></b><p></p></div><div class="acts"><button class="btn btn-ok">通过</button><button class="btn btn-no">拒绝</button></div>`;
    el.querySelector("a").href = w.url;
    el.querySelector("img").src = w.thumb_url;
    el.querySelector("b").textContent = w.title;
    el.querySelector("p").textContent = `${w.width}×${w.height} · ${CAT_NAME[w.category] || w.category} · ${(w.tags || []).join(" ")}`;
    const [ok, no] = el.querySelectorAll(".acts button");
    const act = async (s) => {
      try { await api.setStatus(w.id, s); el.remove(); refreshPendingBadge(); if (s === "approved") reload(); }
      catch (e) { toast("操作失败：" + e.message); }
    };
    ok.onclick = () => act("approved");
    no.onclick = () => act("rejected");
    list.append(el);
  }
};

// ---------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------
(async function init() {
  const name = CFG.SITE_NAME || "Aurora 壁纸";
  $("#siteName").textContent = name;
  document.title = `${name} · 4K 高清壁纸`;
  if (CFG.REPO_URL) $("#repoLink").href = CFG.REPO_URL;
  renderChips();
  resetCols();
  try {
    if (CFG.SUPABASE_URL && CFG.SUPABASE_KEY) {
      const { createClient } = await import(SUPABASE_JS);
      api = supabaseApi(createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY));
    } else {
      api = demoApi();
    }
  } catch (e) {
    console.error(e);
    toast("Supabase 加载失败，已切换到演示模式", 4000);
    api = demoApi();
  }
  show($("#demoBanner"), api.demo);
  api.onAuth((u) => { if (u?.id !== state.user?.id) applyUser(u); });
  await applyUser(await api.currentUser());
  api.count().then((n) => { $("#heroStat").textContent = `已收录 ${fmtNum(n)} 张 4K / 2K 高清壁纸，免费下载`; }).catch(() => {});
  reload();
})();
