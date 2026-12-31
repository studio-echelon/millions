-- Commentaires publics : tout le monde lit, un compte écrit sous son nom, 10 par minute au plus.
create table public.commentaires (
  id bigint generated always as identity primary key,
  sujet text not null check (length(sujet) between 1 and 200),
  auteur uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reponse_a bigint references public.commentaires (id) on delete cascade,
  texte text not null check (length(btrim(texte)) between 1 and 4000),
  masque boolean not null default false,
  cree_le timestamptz not null default now(),
  modifie_le timestamptz
);
create index on public.commentaires (sujet, id desc);
create index on public.commentaires (auteur, cree_le desc);
create index on public.commentaires (reponse_a);
alter table public.commentaires enable row level security;

revoke all on public.commentaires from anon, authenticated;
grant select on public.commentaires to anon, authenticated;
grant insert (sujet, reponse_a, texte), update (texte), delete on public.commentaires to authenticated;
grant all on public.commentaires to service_role;

create policy "lire les commentaires visibles" on public.commentaires for select using (not masque or auteur = (select auth.uid()));
create policy "écrire sous son nom" on public.commentaires for insert to authenticated with check (auteur = (select auth.uid()));
create policy "corriger le sien" on public.commentaires for update to authenticated using (auteur = (select auth.uid())) with check (auteur = (select auth.uid()));
create policy "effacer le sien" on public.commentaires for delete to authenticated using (auteur = (select auth.uid()));

create function public.commentaires_controle() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.texte is distinct from old.texte then new.modifie_le := now(); end if;
    return new;
  end if;
  if new.reponse_a is not null and not exists (select from public.commentaires c where c.id = new.reponse_a and c.sujet = new.sujet) then
    raise exception 'Ce commentaire n''existe pas ici' using errcode = '23503';
  end if;
  -- Le verrou empêche de contourner la limite en envoyant tout au même instant.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('commentaires' || new.auteur, 0));
  if (select count(*) from public.commentaires c where c.auteur = new.auteur and c.cree_le > pg_catalog.clock_timestamp() - interval '1 minute') >= 10 then
    raise exception 'Trop de commentaires, attendez une minute' using errcode = 'PT429';
  end if;
  return new;
end $$;
revoke all on function public.commentaires_controle() from public, anon, authenticated;
create trigger controle before insert or update on public.commentaires for each row execute function public.commentaires_controle();
