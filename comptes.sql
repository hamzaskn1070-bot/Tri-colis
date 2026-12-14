-- Étape 3 : donner un rôle aux comptes créés (resp@, crl001@ … crl005@neargo.invalid)
insert into public.profils (id, identifiant, role, tournee)
select id, split_part(email, '@', 1),
  case when email like 'resp@%' then 'responsable' else 'livreur' end,
  case when email ~ '^crl[0-9]+@' then substring(email from '[0-9]+')::int end
from auth.users
where email = 'resp@neargo.invalid' or email ~ '^crl[0-9]+@neargo\.invalid$'
on conflict (id) do nothing;

select identifiant, role, tournee from public.profils order by identifiant;
