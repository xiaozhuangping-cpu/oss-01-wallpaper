-- =====================================================================
-- 开源小系统 01 · 4K 壁纸站  数据库初始化脚本
-- 用法：Supabase 控制台 → SQL Editor → New query → 粘贴全文 → Run
-- 可重复执行（已存在的对象会跳过或覆盖）
-- =====================================================================

-- 1. 壁纸表 ------------------------------------------------------------
create table if not exists public.wallpapers (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 60),
  category    text not null default 'other',
  tags        text[] not null default '{}',
  width       int  not null check (width > 0),
  height      int  not null check (height > 0),
  orientation text generated always as (case when width >= height then 'landscape' else 'portrait' end) stored,
  is_4k       boolean generated always as (greatest(width, height) >= 3840) stored,
  url         text not null,
  thumb_url   text not null,
  downloads   int  not null default 0,
  likes       int  not null default 0,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  uploader    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists wallpapers_status_created_idx on public.wallpapers (status, created_at desc);
create index if not exists wallpapers_tags_idx on public.wallpapers using gin (tags);

-- 2. 管理员表（把自己加进来就能在网页里审核投稿） -----------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- 3. 收藏表 ------------------------------------------------------------
create table if not exists public.favorites (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  wallpaper_id uuid not null references public.wallpapers (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (user_id, wallpaper_id)
);

-- 4. 函数 --------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- 下载计数：匿名用户也能调用，只对已上架的壁纸生效
create or replace function public.increment_download(wid uuid) returns void
language sql security definer set search_path = public as $$
  update public.wallpapers set downloads = downloads + 1 where id = wid and status = 'approved';
$$;
grant execute on function public.increment_download(uuid) to anon, authenticated;

-- 收藏数自动同步
create or replace function public.sync_likes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.wallpapers set likes = likes + 1 where id = new.wallpaper_id;
  elsif tg_op = 'DELETE' then
    update public.wallpapers set likes = greatest(likes - 1, 0) where id = old.wallpaper_id;
  end if;
  return null;
end $$;
drop trigger if exists favorites_sync_likes on public.favorites;
create trigger favorites_sync_likes after insert or delete on public.favorites
  for each row execute function public.sync_likes();

-- 5. 行级安全（RLS）---------------------------------------------------
alter table public.wallpapers enable row level security;
alter table public.admins     enable row level security;
alter table public.favorites  enable row level security;

drop policy if exists "wp_select" on public.wallpapers;
create policy "wp_select" on public.wallpapers for select
  using (status = 'approved' or uploader = auth.uid() or public.is_admin());

-- 登录用户可投稿，但只能以「待审核」状态、以自己身份提交
drop policy if exists "wp_insert" on public.wallpapers;
create policy "wp_insert" on public.wallpapers for insert to authenticated
  with check (uploader = auth.uid() and status = 'pending' and downloads = 0 and likes = 0);

drop policy if exists "wp_update_admin" on public.wallpapers;
create policy "wp_update_admin" on public.wallpapers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "wp_delete" on public.wallpapers;
create policy "wp_delete" on public.wallpapers for delete to authenticated
  using (public.is_admin() or (uploader = auth.uid() and status <> 'approved'));

drop policy if exists "admins_self" on public.admins;
create policy "admins_self" on public.admins for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "fav_select" on public.favorites;
create policy "fav_select" on public.favorites for select to authenticated using (user_id = auth.uid());
drop policy if exists "fav_insert" on public.favorites;
create policy "fav_insert" on public.favorites for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "fav_delete" on public.favorites;
create policy "fav_delete" on public.favorites for delete to authenticated using (user_id = auth.uid());

-- 6. 图片存储桶（公开读，登录用户只能往自己的文件夹上传，单文件 20MB）---
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wallpapers', 'wallpapers', true, 20971520, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "wp_storage_insert" on storage.objects;
create policy "wp_storage_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'wallpapers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "wp_storage_delete" on storage.objects;
create policy "wp_storage_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'wallpapers' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text));

-- =====================================================================
-- 完成后：先在网站上用邮箱登录一次，再执行下面这句把自己设为管理员
--   insert into public.admins (user_id)
--   select id from auth.users where email = '你的邮箱' on conflict do nothing;
-- =====================================================================
