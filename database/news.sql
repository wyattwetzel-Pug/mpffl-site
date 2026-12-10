-- MPFFL News: the league newsletter. Articles, stories, photos and rumors, with pictures.
-- Everyone can read it. Only an account the commissioner made an Editor (and the commissioner) can write it.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks, undoes everything the test did,
-- and lists the results.

-- Editor: an account that may write the News page and nothing more. The commissioner turns it on for an
-- account on the Account page (Admin switch on, Accounts list). It gives no other powers.
alter table public.profiles add column if not exists is_editor boolean not null default false;

-- One row for each post. Pictures are made smaller by the website before they are sent: "images" holds the
-- full pictures shown in the post, "thumbs" a small copy of each for the front page.
create table if not exists public.news_posts (
  id bigint generated always as identity primary key,
  kind text not null,
  title text not null check (length(title) between 1 and 200),
  body text not null default '' check (length(body) <= 20000),
  images jsonb not null default '[]'::jsonb,
  thumbs jsonb not null default '[]'::jsonb,
  pinned boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  author uuid
);

-- The kinds of post. (Running this again adds any new kinds to a table made by an earlier copy of this file.)
alter table public.news_posts drop constraint if exists news_posts_kind_check;
alter table public.news_posts add constraint news_posts_kind_check
  check (kind in ('article', 'story', 'photo', 'trade', 'rumor', 'injury', 'league'));

-- Nobody reads or writes this table directly. Only the functions below do.
alter table public.news_posts enable row level security;
revoke all on public.news_posts from anon, authenticated;

-- Who may write the News page: an Editor, or the commissioner.
create or replace function public.is_editor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and (is_editor or is_admin))
$$;

-- A list of pictures the website made: at most 6, each a JPEG of a sensible size.
create or replace function public.news_pictures_ok(p_list jsonb, p_most int) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_list) = 'array' and jsonb_array_length(p_list) <= 6 and not exists (
    select 1 from jsonb_array_elements(p_list) e
    where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > p_most
      or (e #>> '{}') !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')
$$;

-- The News: the newest 300 posts (pinned first). Only the newest few come with a small picture (their first one);
-- History asks for the others' pictures with news_thumbs as it shows them, so the page stays quick to load.
create or replace function public.news_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body,
      'thumbs', case when x.n <= 12 and jsonb_array_length(x.thumbs) > 0 then jsonb_build_array(x.thumbs->0) else '[]'::jsonb end,
      'pictures', jsonb_array_length(x.images), 'pinned', x.pinned,
      'at', floor(extract(epoch from x.created_at) * 1000)::bigint) order by x.n), '[]'::jsonb)
  from (select p.*, row_number() over (order by p.pinned desc, p.created_at desc) as n
    from public.news_posts p order by p.pinned desc, p.created_at desc limit 300) x
$$;

-- The small first picture of each of up to 50 posts, as { "id": picture }.
create or replace function public.news_thumbs(p_ids bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.id::text, p.thumbs->0), '{}'::jsonb)
  from public.news_posts p
  where p.id = any (p_ids[1:50]) and jsonb_array_length(p.thumbs) > 0
$$;

-- One post's full pictures.
create or replace function public.news_pictures(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.images from public.news_posts p where p.id = p_id), '[]'::jsonb)
$$;

-- Writes a post: a new one when p_id is null, otherwise changes that post. Editors and the commissioner only.
create or replace function public.news_save(p_id bigint, p_kind text, p_title text, p_body text,
  p_images jsonb, p_thumbs jsonb, p_pinned boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  saved bigint;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if not public.is_editor() then raise exception 'Only the News editor can write the News page.'; end if;
  if p_kind is null or p_kind not in ('article', 'story', 'photo', 'trade', 'rumor', 'injury', 'league') then raise exception 'Pick what kind of post this is.'; end if;
  if length(trim(coalesce(p_title, ''))) = 0 or length(p_title) > 200 then raise exception 'Give the post a headline (up to 200 letters).'; end if;
  if length(coalesce(p_body, '')) > 20000 then raise exception 'The story is too long.'; end if;
  if not public.news_pictures_ok(coalesce(p_images, '[]'::jsonb), 900000)
    or not public.news_pictures_ok(coalesce(p_thumbs, '[]'::jsonb), 120000)
    or jsonb_array_length(coalesce(p_images, '[]'::jsonb)) <> jsonb_array_length(coalesce(p_thumbs, '[]'::jsonb)) then
    raise exception 'Those pictures could not be saved.';
  end if;
  if p_id is null then
    insert into public.news_posts (kind, title, body, images, thumbs, pinned, author)
      values (p_kind, trim(p_title), coalesce(p_body, ''), coalesce(p_images, '[]'::jsonb), coalesce(p_thumbs, '[]'::jsonb),
        coalesce(p_pinned, false), (select auth.uid()))
      returning id into saved;
  else
    update public.news_posts p set kind = p_kind, title = trim(p_title), body = coalesce(p_body, ''),
      images = coalesce(p_images, '[]'::jsonb), thumbs = coalesce(p_thumbs, '[]'::jsonb), pinned = coalesce(p_pinned, false),
      updated_at = clock_timestamp()
      where p.id = p_id returning p.id into saved;
    if saved is null then raise exception 'That post is gone.'; end if;
  end if;
  return saved;
end $$;

-- Takes a post down. Editors and the commissioner only.
create or replace function public.news_delete(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if not public.is_editor() then raise exception 'Only the News editor can take posts down.'; end if;
  delete from public.news_posts p where p.id = p_id;
end $$;

-- The commissioner makes an account an Editor, or stops it being one.
create or replace function public.news_set_editor(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Only the commissioner can choose the News editor.'; end if;
  update public.profiles set is_editor = coalesce(p_on, false) where id = p_user;
end $$;

-- An account can see its own Editor setting, but only the commissioner (through news_set_editor) can change it.
revoke update on public.profiles from authenticated;
grant update (team_id) on public.profiles to authenticated;

-- Who may call what.
revoke all on function public.is_editor(), public.news_pictures_ok(jsonb, int), public.news_list(), public.news_pictures(bigint), public.news_thumbs(bigint[]),
  public.news_save(bigint, text, text, text, jsonb, jsonb, boolean), public.news_delete(bigint), public.news_set_editor(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.news_list(), public.news_pictures(bigint), public.news_thumbs(bigint[]) to anon, authenticated;
grant execute on function public.is_editor(), public.news_save(bigint, text, text, text, jsonb, jsonb, boolean),
  public.news_delete(bigint), public.news_set_editor(uuid, boolean) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.news_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  photo constant text := 'data:image/jpeg;base64,AAAA';
  post bigint;
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    -- This account becomes an ordinary BUK owner who is not an Editor.
    update public.profiles set is_admin = false, is_editor = false, team_id = 'robby' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An owner who is not the Editor writes a post'::text;
    begin
      perform public.news_save(null, 'article', 'Test', 'Words', '[]'::jsonb, '[]'::jsonb, false);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner makes themself the Editor'::text;
    begin
      perform public.news_set_editor(tester, true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner turns on Editor in their own account row'::text;
    begin
      update public.profiles set is_editor = true where id = tester;
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_editor = true where id = tester;
    set local role authenticated;

    tried := tried || 'The Editor writes a post with a picture (should work)'::text;
    begin
      post := public.news_save(null, 'trade', 'Trade talks heating up', 'Sources say...', jsonb_build_array(photo), jsonb_build_array(photo), true);
      outcome := outcome || (case when public.news_list()->0->>'title' = 'Trade talks heating up'
        and public.news_pictures(post)->>0 = photo then 'OK - saved' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'History can fetch a post''s small picture (should work)'::text;
    outcome := outcome || (case when public.news_thumbs(array[post])->>post::text = photo then 'OK' else 'PROBLEM' end)::text;

    tried := tried || 'The front page list leaves out the full pictures'::text;
    outcome := outcome || (case when public.news_list()->0 ? 'images' then 'PROBLEM' else 'OK' end)::text;

    tried := tried || 'The Editor changes the post into an Injury post (should work)'::text;
    begin
      perform public.news_save(post, 'injury', 'Changed', '', '[]'::jsonb, '[]'::jsonb, false);
      outcome := outcome || (case when public.news_list()->0->>'title' = 'Changed' then 'OK - changed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'Something that is not a picture is saved'::text;
    begin
      perform public.news_save(null, 'photo', 'Bad', '', '["<script>alert(1)</script>"]'::jsonb, '["x"]'::jsonb, false);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'A picture that is far too big is saved'::text;
    begin
      perform public.news_save(null, 'photo', 'Big', '', jsonb_build_array('data:image/jpeg;base64,' || repeat('A', 1000000)),
        jsonb_build_array(photo), false);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'The Editor still cannot assign teams to accounts'::text;
    begin
      update public.profiles set team_id = 'wyatt' where id <> tester;
      outcome := outcome || (case when (select count(*) from public.profiles where id <> tester and team_id = 'wyatt') = 0
        then 'OK - nothing changed' else 'PROBLEM - allowed' end)::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'The Editor writes the posts table directly'::text;
    begin
      insert into public.news_posts (kind, title) values ('article', 'Sneaky');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;
    tried := tried || 'A signed-out visitor reads the News (should work)'::text;
    begin
      outcome := outcome || (case when public.news_list()->0->>'title' = 'Changed' then 'OK - visible' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor writes a post'::text;
    begin
      perform public.news_save(null, 'article', 'Test', '', '[]'::jsonb, '[]'::jsonb, false);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege or raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'A signed-out visitor takes a post down'::text;
    begin
      perform public.news_delete(post);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege or raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    -- The commissioner.
    reset role;
    update public.profiles set is_admin = true, is_editor = false, team_id = 'wyatt' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;
    tried := tried || 'The commissioner makes an account the Editor (should work)'::text;
    begin
      perform public.news_set_editor(tester, true);
      outcome := outcome || 'OK - done'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The commissioner takes a post down (should work)'::text;
    begin
      perform public.news_delete(post);
      outcome := outcome || (case when jsonb_array_length(public.news_list()) = 0 or public.news_list()->0->>'id' <> post::text
        then 'OK - removed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    raise exception using errcode = 'P0001', message = 'undo the test';
  exception when raise_exception then
    if sqlerrm <> 'undo the test' then raise; end if; -- the changes made above are now undone
  end;

  return query select i, tried[i], outcome[i] from generate_subscripts(tried, 1) as i;
end $$;

select * from pg_temp.news_check();
