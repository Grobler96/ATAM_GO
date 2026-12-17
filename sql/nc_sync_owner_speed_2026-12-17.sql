-- 17 Dec 2026: the nightly "Add New Customers" step (nc_sync_from_deco) failed three nights running
-- (15, 16, 17 Dec) with "canceling statement due to statement timeout". The slow part was the
-- last step, which gives owner-less customers an owner: for each one it scanned all wip_orders
-- and re-ran wb_norm() on every order (about 8.5 s for 45 customers, limit about 8 s).
-- Now the order names are cleaned once (MATERIALIZED CTE) and each customer's own name is cleaned once
-- (not once per order row), then looked up.
-- Same answer as before; only the last UPDATE changed. Applied by exact text replacement.
do $$
declare d text; old text; new text;
begin
  d := pg_get_functiondef('public.nc_sync_from_deco(integer)'::regprocedure);
  if position('n2.k1, n2.k2' in d) > 0 then raise notice 'already patched'; return; end if;
  if position('wip_all as materialized' in d) = 0 then
    old := $o$  update nc_customers nc set owner = x.assigned_to, updated_at = now()
    from ($o$;
    new := $n$  with wip_all as materialized (
      select wb_norm(customer_name) k, assigned_to, date_due from wip_orders
      where assigned_to is not null and btrim(assigned_to) <> '' and wb_norm(customer_name) is not null)
    update nc_customers nc set owner = x.assigned_to, updated_at = now()
    from ($n$;
    if position(old in d) = 0 then raise exception 'text not found'; end if;
    d := replace(d, old, new);
    old := $o$(select w.assigned_to from wip_orders w where w.assigned_to is not null and btrim(w.assigned_to) <> '' and wb_norm(w.customer_name) is not null and wb_norm(w.customer_name) in (wb_norm(n2.company), wb_norm(n2.contact_name)) order by w.date_due desc nulls last limit 1)$o$;
    new := $n$(select w.assigned_to from wip_all w where w.k in (wb_norm(n2.company), wb_norm(n2.contact_name)) order by w.date_due desc nulls last limit 1)$n$;
    if position(old in d) = 0 then raise exception 'text 2 not found'; end if;
    d := replace(d, old, new);
  end if;
  old := $o$wb_norm(n2.company), wb_norm(n2.contact_name)) order by w.date_due$o$;
  new := $n$n2.k1, n2.k2) order by w.date_due$n$;
  if position(old in d) = 0 then raise exception 'text 3 not found'; end if;
  d := replace(d, old, new);
  old := $o$from nc_customers n2 where n2.owner is null) x$o$;
  new := $n$from (select id, email, wb_norm(company) k1, wb_norm(contact_name) k2 from nc_customers where owner is null offset 0) n2) x$n$;
  if position(old in d) = 0 then raise exception 'text 4 not found'; end if;
  d := replace(d, old, new);
  execute d;
end $$;
