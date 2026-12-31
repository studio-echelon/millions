-- Abonnements : chacun voit le sien, seul votre serveur (clé secrète) peut le changer.
create table public.abonnements (
  compte uuid primary key references auth.users (id) on delete cascade,
  formule text not null,
  statut text not null check (statut in ('essai', 'actif', 'impaye', 'annule')),
  fin_le timestamptz not null,
  reference text unique,
  evenement_le timestamptz not null default now()
);
create table public.evenements_paiement (
  id text primary key,
  compte uuid references auth.users (id) on delete set null,
  formule text, statut text, fin_le timestamptz, reference text,
  cree_le timestamptz not null, recu_le timestamptz not null default now()
);
create index on public.abonnements (fin_le);
create index on public.evenements_paiement (compte);
alter table public.abonnements enable row level security;
alter table public.evenements_paiement enable row level security;

revoke all on public.abonnements, public.evenements_paiement from anon, authenticated;
grant select on public.abonnements to authenticated;
grant all on public.abonnements, public.evenements_paiement to service_role;
create policy "voir son abonnement" on public.abonnements for select to authenticated using (compte = (select auth.uid()));

-- À utiliser dans vos règles : using ((select public.est_abonne()))
create function public.est_abonne() returns boolean language sql stable set search_path = '' as
$$ select exists (select from public.abonnements a where a.compte = (select auth.uid()) and a.statut in ('essai', 'actif') and a.fin_le > now()) $$;
revoke all on function public.est_abonne() from public, anon;
grant execute on function public.est_abonne() to authenticated, service_role;

-- Appelée par votre serveur quand Stripe (ou un autre) prévient. Le même événement reçu deux fois ne compte qu'une fois,
-- et un événement en retard n'écrase pas un plus récent. Renvoie vrai si l'abonnement a changé.
create function public.noter_paiement(evenement text, compte uuid, formule text, statut text, fin_le timestamptz, reference text, cree_le timestamptz) returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.evenements_paiement as e (id, compte, formule, statut, fin_le, reference, cree_le)
    values (evenement, noter_paiement.compte, noter_paiement.formule, noter_paiement.statut, noter_paiement.fin_le, noter_paiement.reference, noter_paiement.cree_le) on conflict (id) do nothing;
  if not found then return false; end if;
  insert into public.abonnements as a (compte, formule, statut, fin_le, reference, evenement_le)
    values (noter_paiement.compte, noter_paiement.formule, noter_paiement.statut, noter_paiement.fin_le, noter_paiement.reference, noter_paiement.cree_le)
    on conflict on constraint abonnements_pkey do update set formule = excluded.formule, statut = excluded.statut, fin_le = excluded.fin_le, reference = excluded.reference, evenement_le = excluded.evenement_le
    where a.evenement_le <= excluded.evenement_le;
  return found;
end $$;
revoke all on function public.noter_paiement(text, uuid, text, text, timestamptz, text, timestamptz) from public, anon, authenticated;
grant execute on function public.noter_paiement(text, uuid, text, text, timestamptz, text, timestamptz) to service_role;
