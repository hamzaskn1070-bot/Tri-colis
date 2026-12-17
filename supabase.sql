-- Étape 1 : tables et règles d'accès (à exécuter une fois dans SQL Editor)
create table public.profils (
  id uuid primary key references auth.users on delete cascade,
  identifiant text unique not null,
  role text not null check (role in ('responsable','livreur')),
  tournee int
);
create table public.colis (
  id bigint generated always as identity primary key,
  tournee int, ordre int, adresse text not null, cp int not null,
  lat double precision, lon double precision,
  jour date not null default (now() at time zone 'Europe/Brussels')::date
);
alter table public.profils enable row level security;
alter table public.colis enable row level security;

create policy "voir son profil" on public.profils for select to authenticated
  using (id = auth.uid());
create policy "responsable : tout" on public.colis for all to authenticated
  using (exists (select 1 from public.profils p where p.id = auth.uid() and p.role = 'responsable'))
  with check (exists (select 1 from public.profils p where p.id = auth.uid() and p.role = 'responsable'));
create policy "livreur : sa tournée du jour" on public.colis for select to authenticated
  using (jour = (now() at time zone 'Europe/Brussels')::date
    and tournee = (select p.tournee from public.profils p where p.id = auth.uid()));

revoke all on public.profils, public.colis from anon, authenticated;
grant select on public.profils to authenticated;
grant select, insert, update, delete on public.colis to authenticated;

-- remplace la liste du jour en une seule fois (les jours précédents sont gardés)
create function public.publier(lignes jsonb) returns void language sql security invoker set search_path = '' as $$
  delete from public.colis where jour = (now() at time zone 'Europe/Brussels')::date;
  insert into public.colis (tournee, ordre, adresse, cp, lat, lon)
    select tournee, ordre, adresse, cp, lat, lon
    from jsonb_to_recordset(lignes) as x(tournee int, ordre int, adresse text, cp int, lat double precision, lon double precision);
$$;
revoke execute on function public.publier(jsonb) from public, anon;
grant execute on function public.publier(jsonb) to authenticated;

-- efface chaque nuit les adresses de plus de 6 mois
create extension if not exists pg_cron;
select cron.schedule('effacer-colis', '0 2 * * *',
  $$delete from public.colis where jour < current_date - interval '6 months'$$);

-- sauvegarde en ligne de la liste du responsable (pour changer de téléphone)
create table public.sauvegarde (
  id int primary key check (id = 1),
  donnees jsonb not null,
  maj timestamptz not null default now()
);
alter table public.sauvegarde enable row level security;
create policy "responsable : sauvegarde" on public.sauvegarde for all to authenticated
  using (exists (select 1 from public.profils p where p.id = auth.uid() and p.role = 'responsable'))
  with check (exists (select 1 from public.profils p where p.id = auth.uid() and p.role = 'responsable'));
revoke all on public.sauvegarde from anon, authenticated;
grant select, insert, update on public.sauvegarde to authenticated;
