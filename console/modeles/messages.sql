-- Messages privés : seuls les membres d'une conversation la voient. On l'ouvre avec ouvrir_conversation().
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  titre text check (length(titre) <= 200),
  cree_par uuid references auth.users (id) on delete set null,
  cree_le timestamptz not null default now()
);
create table public.participants (
  conversation uuid not null references public.conversations (id) on delete cascade,
  membre uuid not null references auth.users (id) on delete cascade,
  lu_jusqua bigint not null default 0,
  rejoint_le timestamptz not null default now(),
  primary key (conversation, membre)
);
create table public.messages_prives (
  id bigint generated always as identity primary key,
  conversation uuid not null references public.conversations (id) on delete cascade,
  auteur uuid default auth.uid() references auth.users (id) on delete set null,
  texte text not null check (length(btrim(texte)) between 1 and 8000),
  cree_le timestamptz not null default now(),
  cle uuid -- donnée par le site : un message renvoyé après une coupure n'est gardé qu'une fois
);
create unique index messages_prives_cle on public.messages_prives (auteur, cle);
create index on public.conversations (cree_par, cree_le desc);
create index on public.participants (membre);
create index on public.messages_prives (conversation, id desc);
create index on public.messages_prives (auteur, cree_le desc);
alter table public.conversations enable row level security;
alter table public.participants enable row level security;
alter table public.messages_prives enable row level security;

revoke all on public.conversations, public.participants, public.messages_prives from anon, authenticated;
grant select on public.conversations to authenticated;
grant select, update (lu_jusqua), delete on public.participants to authenticated;
grant select, insert (conversation, texte, cle), delete on public.messages_prives to authenticated;
grant all on public.conversations, public.participants, public.messages_prives to service_role;

-- À part, hors de l'API : la liste des conversations de la personne connectée, calculée une fois par requête.
create schema if not exists prive;
revoke all on schema prive from public;
grant usage on schema prive to authenticated, service_role;
create function prive.mes_conversations() returns setof uuid language sql stable security definer set search_path = '' as
$$ select p.conversation from public.participants p where p.membre = (select auth.uid()) $$;
revoke all on function prive.mes_conversations() from public;
grant execute on function prive.mes_conversations() to authenticated, service_role;

create policy "voir ses conversations" on public.conversations for select to authenticated using (id = any (array(select prive.mes_conversations())));
create policy "voir les membres de ses conversations" on public.participants for select to authenticated using (conversation = any (array(select prive.mes_conversations())));
create policy "marquer comme lu" on public.participants for update to authenticated using (membre = (select auth.uid())) with check (membre = (select auth.uid()));
create policy "quitter" on public.participants for delete to authenticated using (membre = (select auth.uid()));
create policy "lire ses messages" on public.messages_prives for select to authenticated using (conversation = any (array(select prive.mes_conversations())));
create policy "écrire dans ses conversations" on public.messages_prives for insert to authenticated with check (auteur = (select auth.uid()) and conversation = any (array(select prive.mes_conversations())));
create policy "effacer les siens" on public.messages_prives for delete to authenticated using (auteur = (select auth.uid()));

create function public.ouvrir_conversation(membres uuid[], titre text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid(); conv uuid; tous uuid[];
begin
  if moi is null then raise exception 'Connexion nécessaire' using errcode = '42501'; end if;
  select pg_catalog.array_agg(distinct m) into tous from pg_catalog.unnest(membres || moi) m where m is not null;
  if pg_catalog.cardinality(tous) not between 2 and 50 then raise exception 'Il faut entre 2 et 50 membres' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('conversations' || moi, 0));
  if (select count(*) from public.conversations c where c.cree_par = moi and c.cree_le > pg_catalog.clock_timestamp() - interval '1 hour') >= 20 then
    raise exception 'Trop de conversations ouvertes, attendez un peu' using errcode = 'PT429';
  end if;
  insert into public.conversations (titre, cree_par) values (ouvrir_conversation.titre, moi) returning id into conv;
  insert into public.participants (conversation, membre) select conv, m from pg_catalog.unnest(tous) m;
  return conv;
end $$;
revoke all on function public.ouvrir_conversation(uuid[], text) from public, anon;
grant execute on function public.ouvrir_conversation(uuid[], text) to authenticated;

-- Appelée par le guichet : écrit un paquet entier d'un coup, en vérifiant que chaque auteur est bien membre.
create function prive.absorber(cles uuid[], conversations uuid[], auteurs uuid[], textes text[]) returns table (rang bigint, id bigint, refus boolean) language sql set search_path = '' as $$
  with e as (select t.*, exists (select from public.participants p where p.conversation = t.conversation and p.membre = t.auteur) as bon
      from unnest(cles, conversations, auteurs, textes) with ordinality as t (cle, conversation, auteur, texte, rang)),
    neuf as (insert into public.messages_prives as m (conversation, auteur, texte, cle) select e.conversation, e.auteur, e.texte, e.cle from e where e.bon order by e.rang
      on conflict (auteur, cle) do nothing returning m.id, m.auteur, m.cle)
  select e.rang, coalesce(neuf.id, (select m.id from public.messages_prives m where m.auteur = e.auteur and m.cle = e.cle)), not e.bon
    from e left join neuf on neuf.auteur = e.auteur and neuf.cle = e.cle
$$;
revoke all on function prive.absorber(uuid[], uuid[], uuid[], text[]) from public;
grant execute on function prive.absorber(uuid[], uuid[], uuid[], text[]) to service_role;

-- Les nouveaux messages arrivent en direct, avec les mêmes règles.
do $$ begin
  if exists (select from pg_publication where pubname = 'supabase_realtime' and not puballtables) then alter publication supabase_realtime add table public.messages_prives; end if;
end $$;
