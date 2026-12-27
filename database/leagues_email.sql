-- Join / Add a League: emails the admin when someone asks to join, through Brevo (brevo.com).
-- FIRST save the Brevo key in Supabase's Vault with the name brevo_key. Never put the key in this file.
-- Then paste all of this in the SQL Editor of the MPFFL project, and press Run. pugfantasy.com must be authenticated in Brevo.

insert into public.site_settings (key, value) values
  ('site_url', 'https://pugfantasy.com/leagues/'),
  ('sender_email', 'leagues@pugfantasy.com')
on conflict (key) do nothing; -- running this again keeps the sender chosen before

create extension if not exists pg_net;

create or replace function public.x_html(p_text text) returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(coalesce(p_text, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;

create or replace function public.x_email_admins(p_request uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  api_key text := (select decrypted_secret from vault.decrypted_secrets where name = 'brevo_key');
  site_url text := (select value from public.site_settings where key = 'site_url');
  sender text := (select value from public.site_settings where key = 'sender_email');
  r record;
begin
  if api_key is null or site_url !~ '^https?://' or sender !~ '@' then return; end if;
  for r in
    select a.email as admin_email, q.name, u.email, l.name as league, l.id
    from public.join_requests q join public.leagues l on l.id = q.league_id join auth.users u on u.id = q.user_id
      join public.members m on m.league_id = l.id and m.is_admin join auth.users a on a.id = m.user_id
    where q.id = p_request
  loop
    perform net.http_post(
      url := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('Content-Type', 'application/json', 'api-key', api_key),
      body := jsonb_build_object(
        'sender', jsonb_build_object('name', 'Pug Fantasy', 'email', sender),
        'to', jsonb_build_array(jsonb_build_object('email', r.admin_email)),
        'subject', r.name || ' wants to join ' || r.league,
        'htmlContent', '<html><body><p><b>' || public.x_html(r.name) || '</b> (' || public.x_html(r.email) || ') typed the password for <b>' ||
          public.x_html(r.league) || '</b> and wants to join.</p><p><a href="' || public.x_html(site_url || '#l/' || r.id || '/people') ||
          '">Choose their team</a></p><p>Don''t know them? Open the same page and press Decline.</p></body></html>'));
  end loop;
end $$;
revoke all on function public.x_email_admins(uuid), public.x_html(text) from public, anon, authenticated;

select case when exists (select 1 from vault.decrypted_secrets where name = 'brevo_key') then 'OK' else 'PROBLEM: save the key in the Vault as brevo_key;' end || ' email key' as result
union all select case when (select value from public.site_settings where key = 'site_url') ~ '^https?://' then 'OK' else 'PROBLEM: fill in the' end || ' site address'
union all select case when (select value from public.site_settings where key = 'sender_email') ~ '@' then 'OK' else 'PROBLEM: fill in the' end || ' sender email';
