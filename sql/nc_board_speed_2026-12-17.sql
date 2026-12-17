-- 17 Dec 2026: the New customers board view (nc_board) took about 10 s per load: for every customer
-- it re-cleaned every quote's customer name with wb_norm() (about 440,000 regex calls). The page
-- loads it on every visit, and it hogged the database so other tabs loading at the same moment
-- (Customer spend: six calls) were cancelled by the 8 s statement limit. Now each quote name and
-- each customer name is cleaned once. Same columns, same rows (checked: 93 rows, 0 different).
create or replace view public.nc_board as
 WITH qn AS MATERIALIZED (
   SELECT qb.created_at, qb.quote_value, qb.order_id, qb.approved_at,
          lower(btrim(qb.contact_email)) AS e, wb_norm(qb.customer_name) AS k
   FROM quotes_board qb)
 SELECT c.id,
    c.source,
    c.deco_customer_id,
    c.company,
    c.contact_name,
    c.email,
    c.phone,
    c.owner,
    c.first_seen,
    c.interests,
    c.decoration,
    c.est_qty,
    c.has_logo,
    c.staff_count,
    c.timing,
    c.decision_maker,
    c.budget,
    c.notes,
    c.catalogue_posted_at,
    c.catalogue_posted_by,
    c.login_created_at,
    c.login_created_by,
    c.ready_at,
    c.ready_by,
    c.parked_until,
    c.closed_at,
    c.closed_reason,
    c.first_order_id,
    c.first_order_value,
    c.first_order_summary,
    c.created_at,
    c.created_by,
    c.updated_at,
    c.updated_by,
    la.created_at AS last_activity_at,
    la.by_name AS last_activity_by,
    la.method AS last_activity_method,
    la.outcome AS last_activity_outcome,
    la.note AS last_activity_note,
    la.follow_up_on,
    COALESCE(ac.n, 0) AS activity_count,
    em.chase_no AS email_no,
    em.sent_at AS email_sent_at,
    em.reply_due_at AS email_due_at,
    em.replied_at AS email_replied_at,
    em.sender_email AS email_sender,
    m.total_orders AS deco_total_orders,
    m.last_order_date AS deco_last_order_date,
    q.quote_count,
    q.last_quote_at,
    q.last_quote_value,
    q.last_quote_id,
    q.last_quote_approved_at
   FROM ((((((select c0.*, lower(c0.email) AS le, wb_norm(c0.company) AS k1, wb_norm(c0.contact_name) AS k2 from nc_customers c0 offset 0) c
     LEFT JOIN LATERAL ( SELECT a.id,
            a.nc_id,
            a.by_name,
            a.method,
            a.outcome,
            a.note,
            a.follow_up_on,
            a.created_at
           FROM nc_activity a
          WHERE (a.nc_id = c.id)
          ORDER BY a.created_at DESC, a.id DESC
         LIMIT 1) la ON (true))
     LEFT JOIN LATERAL ( SELECT (count(*))::integer AS n
           FROM nc_activity a
          WHERE (a.nc_id = c.id)) ac ON (true))
     LEFT JOIN LATERAL ( SELECT e.chase_no,
            e.sent_at,
            e.reply_due_at,
            e.replied_at,
            e.sender_email
           FROM nc_emails e
          WHERE ((e.nc_id = c.id) AND (e.status = 'sent'::text))
          ORDER BY e.sent_at DESC
         LIMIT 1) em ON (true))
     LEFT JOIN LATERAL ( SELECT x.total_orders,
            x.last_order_date
           FROM customer_reorder_metrics x
          WHERE (x.customer_id = c.deco_customer_id)
         LIMIT 1) m ON (true))
     LEFT JOIN LATERAL ( SELECT (count(*))::integer AS quote_count,
            max(qb.created_at) AS last_quote_at,
            (array_agg(qb.quote_value ORDER BY qb.created_at DESC))[1] AS last_quote_value,
            (array_agg(qb.order_id ORDER BY qb.created_at DESC))[1] AS last_quote_id,
            max(qb.approved_at) AS last_quote_approved_at
           FROM qn qb
          WHERE (((c.email IS NOT NULL) AND (qb.e = c.le)) OR ((qb.k IS NOT NULL) AND (qb.k = c.k1 OR qb.k = c.k2)))) q ON (true));

-- create or replace view drops the view options: put security_invoker back (signed-in user rules apply).
alter view public.nc_board set (security_invoker = true);
