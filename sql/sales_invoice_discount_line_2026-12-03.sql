-- Discount line on sales invoices (3 Dec 2026, v103). Steph: HH order 637002 had a GBP 3.00 discount in DecoNetwork (order total 121.80 inc VAT)
-- but GO built the invoice from the product and shipping lines only (125.40 inc VAT). The existing discount_check held it for review, but GO had no
-- way to put the discount on the invoice, so a person had to take it off by hand.
-- Now, when the invoice comes out more than GBP 1 above the DecoNetwork order total, stage_sales_invoice adds a negative "Discount" line so the invoice
-- equals the order total (discount = invoice net - (DecoNetwork billable - DecoNetwork tax)) and gives it the review reason discount_added, so it is
-- never approved automatically. Only when: DecoNetwork charged VAT, every line is at 20%, this is the first invoice for the order, the discount is
-- more than 0 and at most half the invoice, and the new total matches the DecoNetwork total within 2p. Otherwise the old discount_check holds.
-- Patched in place by exact text replacement; does nothing if the text is not found or already patched.
do $$
declare
  d text := pg_get_functiondef('public.stage_sales_invoice(jsonb)'::regprocedure);
  a1 text := E'  v_prior_n integer;\nbegin\n';
  b1 text := E'  v_prior_n integer;\n  v_disc numeric;\nbegin\n';
  a2 text := E'    if v_expected_inc - v_dn_billable > 1.00 then\n      v_reasons := array_append(v_reasons, ''discount_check''::text);\n    end if;\n';
  b2 text := E'    if v_expected_inc - v_dn_billable > 1.00 then\n'
    || E'      v_disc := null;\n'
    || E'      if v_dn_tax > 0 and v_taxable = v_subtotal\n'
    || E'         and not exists (select 1 from pending_sales_invoices where order_id = v_order and invoice_number <> v_inv and status in (''approved'', ''in_review'', ''posted'')) then\n'
    || E'        v_disc := round(v_subtotal - (v_dn_billable - v_dn_tax), 2);\n'
    || E'        if not (v_disc > 0 and v_disc <= round(v_subtotal * 0.5, 2)\n'
    || E'                and abs((v_subtotal - v_disc) + round((v_subtotal - v_disc) * 0.2, 2) - v_dn_billable) <= 0.02) then\n'
    || E'          v_disc := null;\n'
    || E'        end if;\n'
    || E'      end if;\n'
    || E'      if v_disc is not null then\n'
    || E'        v_lines := coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(v_lines) with ordinality t(e, o) where coalesce(e->>''kind'', '''') <> ''address''), ''[]''::jsonb)\n'
    || E'                   || jsonb_build_array(jsonb_build_object(''description'', ''Discount (as on the DecoNetwork order)'', ''qty'', 1, ''unit_price'', -v_disc, ''kind'', ''product'', ''tax_type'', ''OUTPUT2''))\n'
    || E'                   || coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(v_lines) with ordinality t(e, o) where e->>''kind'' = ''address''), ''[]''::jsonb);\n'
    || E'        v_subtotal := public.psi_lines_total(v_lines);\n'
    || E'        v_taxable := v_subtotal;\n'
    || E'        v_reasons := array_append(v_reasons, ''discount_added''::text);\n'
    || E'      else\n'
    || E'        v_reasons := array_append(v_reasons, ''discount_check''::text);\n'
    || E'      end if;\n'
    || E'    end if;\n';
begin
  if position('discount_added' in d) > 0 then raise notice 'already patched'; return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 then raise exception 'text to replace not found'; end if;
  d := replace(replace(d, a1, b1), a2, b2);
  execute d;
end $$;
