// pending_invoices_review.js
// Powers the "Invoice Review" tab, the gate BEFORE anything reaches Xero.
// Every invoice sits here, fully editable, until approved. Nothing here
// has touched Xero yet. Reuses window._atamSb same as discrepancies.js.

(function () {
  'use strict';

  const RETRY_MATCH_WEBHOOK = 'https://atamcpi.app.n8n.cloud/webhook/retry-po-match';
  const CREATE_XERO_SUPPLIER_WEBHOOK = 'https://atamcpi.app.n8n.cloud/webhook/create-xero-supplier';

  const MATCH_META = {
    clean_match:        { stamp: '✓', cls: 'clean',  label: 'Clean match' },
    vendor_mismatch:     { stamp: 'V', cls: 'vendor', label: 'Vendor mismatch' },
    amount_variance:     { stamp: '%', cls: 'amount', label: 'Amount variance' },
    no_po_match:         { stamp: '?', cls: 'nomatch', label: 'No PO match' },
    duplicate_suspected: { stamp: '⚠', cls: 'vendor', label: 'Possible duplicate' },
    pending:             { stamp: '…', cls: 'nomatch', label: 'Not yet matched' },
  };

  let allRows = [];
  let approvedRows = [];
  let rejectedRows = [];
  let inReviewRows = [];
  let postedRows = [];
  let postedTotal = 0;
  let otherRows = [];

  async function getSb() {
    if (window._atamSb) return window._atamSb;
    const SUPABASE_URL = 'https://aobosyvlhgkxhjxkfzlz.supabase.co';
    const SUPABASE_ANON = 'sb_publishable_4Ii8Z8bGgQ5OrSKB2at_GA_GubBsWC1';
    window._atamSb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON);
    return window._atamSb;
  }

  // Notes are free text typed by people - always escape before putting them in the page.
  function escHtml(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  // A note a person wrote and wants kept. The poster's own bounce text ("AUTO-POST ...") is not a person's note.
  function keptNote(row) {
    const n = (row && row.review_notes) ? String(row.review_notes) : '';
    return (n.trim() && !n.startsWith('AUTO-POST')) ? n : '';
  }
  function fmtMoney(n) {
    return '£' + Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtDate(d) {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  // VAT on carriage (19 Nov 2026, v93). The identified delivery/carriage charge is ex VAT and is NOT on the PO, so the PO side of the comparison must add the
  // carriage AND the VAT on it. It used to add the carriage after the VAT, so the PO total was short by the VAT on the carriage (Steph: 876991 out by 1.39,
  // 876997 by 1.72). The rate is the PO's own (tax / sub total), else the invoice's (vat / goods), snapped to 20% when it is within 1% of it (rounding in
  // DecoNetwork's tax figure would otherwise move the answer by a penny or two).
  function carriageVatRate(row) {
    const sub = Number(row.matched_po_sub_total) || 0, tax = Number(row.matched_po_tax) || 0;
    const goods = Number(row.extracted_goods) || 0, vat = Number(row.extracted_vat) || 0;
    let rate = 0;
    if (sub > 0 && tax > 0) rate = tax / sub;
    else if (goods > 0 && vat > 0) rate = vat / goods;
    if (Math.abs(rate - 0.2) < 0.01) rate = 0.2;
    return rate;
  }
  function carriageVat(row) {
    const d = Number(row.identified_delivery_charge) || 0;
    return d > 0 ? Math.round(d * carriageVatRate(row) * 100) / 100 : 0;
  }
  // Total quantity under the invoice lines (Steph, 10 Dec 2026). Only when the reader found a quantity on every line that has a price; otherwise nothing is shown rather than a wrong total.
  function qtyTotalRow(items, cls) {
    const priced = (items || []).filter(li => li && (Number(li.line_total) || 0) !== 0);
    if (!priced.length || priced.some(li => !(Number(li.quantity) > 0))) return '';
    const total = Math.round(priced.reduce((a, li) => a + Number(li.quantity), 0) * 1000) / 1000;
    return `<div class="${cls}" style="font-weight:600"><span>Total quantity</span><span>${total}</span><span></span>${cls.indexOf('rev-x-line') >= 0 ? '<span></span>' : ''}</div>`;
  }

  // Carriage already on the PO (19 Nov 2026, v96, Steph: BTC 203549328). Some DecoNetwork POs already carry a delivery line (this one: sub total 25.95 includes a 4.95
  // delivery line). The invoice total then equals the PO as it stands, and adding the carriage to the PO side again made it look 4.95 + VAT out. When the invoice
  // total is within GBP 1 or 2% of the PO as it stands, but NOT within that of the PO plus carriage and its VAT, the carriage is treated as already on the PO.
  function carriageAlreadyOnPo(row) {
    const d = Number(row.identified_delivery_charge) || 0;
    if (!(d > 0)) return false;
    const poAsIs = (Number(row.matched_po_sub_total) || 0) + (Number(row.matched_po_tax) || 0);
    const inv = (Number(row.extracted_goods) || 0) + (Number(row.extracted_vat) || 0);
    const near = (a, b) => { const diff = Math.abs(a - b); return diff <= 1 || (b !== 0 && diff / Math.abs(b) <= 0.02); };
    return near(inv, poAsIs) && !near(inv, poAsIs + d + carriageVat(row));
  }
  // A delivery charge the PO's own TAX already covers (19 Nov 2026, v100, Steph: 876997). DecoNetwork can put a delivery charge on a PO that is not in the sub total
  // but whose VAT IS in the tax figure (sub total 20.33, tax 5.86, total 35.09: the tax is 28.8% of the sub total because it also covers an 8.90 delivery).
  // Adding the invoice's carriage and its VAT on top of that counted the delivery twice (PO side 37.27 against an invoice of 34.72). When the PO's tax is clearly
  // more than 20% of its sub total, the charge is worked out from the tax (tax / 0.2 - sub total) and shown as the PO's own delivery.
  function poOwnCharge(row) {
    const sub = Number(row.matched_po_sub_total) || 0, tax = Number(row.matched_po_tax) || 0;
    if (!(sub > 0) || !(tax > 0) || tax / sub <= 0.21) return 0;
    const extra = Math.round((tax / 0.2 - sub) * 100) / 100;
    return extra > 0.5 ? extra : 0;
  }
  // For the editable <input type="date">, which needs YYYY-MM-DD with no time
  // component - extracted_invoice_date is already stored as a plain date, but
  // this guards against it ever arriving as a full timestamp string instead.
  function toDateInputValue(d) {
    if (!d) return '';
    const s = String(d);
    return s.length >= 10 ? s.slice(0, 10) : s;
  }

  async function loadPending() {
    // Re-rendering rebuilds every card from scratch, closed by default - without
    // this, approving/rejecting/etc. collapses whatever card was open (plus any
    // others), the page shrinks, and the browser clamps scroll position to fit the
    // new shorter page, dumping the person near the bottom. Remembering what was
    // open and where they were scrolled, then restoring both after render, fixes
    // that jump.
    const openIds = Array.from(document.querySelectorAll('.rev-case.open'))
      .map(el => el.id)
      .filter(Boolean);
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;

    const sb = await getSb();
    const { data, error } = await sb
      .from('pending_invoices')
      .select('*')
      .eq('status', 'awaiting_review')
      .order('received_at', { ascending: false })
      .limit(200);
    if (error) {
      console.error('[Review] load error', error);
      document.getElementById('reviewList').innerHTML = '<div class="rev-empty">Couldn\'t load pending invoices. Check the console.</div>';
      return;
    }
    allRows = data || [];
    renderSummary();
    renderList();
    await loadApproved();
    await loadRejected();
    await loadInReview();
    await loadPosted();
    await loadOther();
    await loadSplit();
    syncTabCounts();

    if (openIds.length) {
      openIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('open');
      });
    }
    requestAnimationFrame(() => window.scrollTo(scrollX, scrollY));
  }

  async function loadInReview() {
    const container = document.getElementById('inReviewList');
    if (!container) return; // index.html hasn't been updated with the new section yet

    const sb = await getSb();
    const { data, error } = await sb
      .from('pending_invoices')
      .select('*')
      .eq('status', 'in_review')
      .order('snoozed_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('[Review] load in_review error', error);
      return;
    }
    inReviewRows = data || [];
    renderInReviewList();
  }

  async function loadApproved() {
    const container = document.getElementById('approvedList');
    if (!container) return; // index.html hasn't been updated with the new section yet

    const sb = await getSb();
    const { data, error } = await sb
      .from('pending_invoices')
      .select('*')
      .eq('status', 'approved')
      .is('xero_bill_id', null)
      .order('reviewed_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('[Review] load approved error', error);
      return;
    }
    approvedRows = data || [];
    renderApprovedList();
  }

  async function loadPosted() {
    const container = document.getElementById('postedList');
    if (!container) return;

    const sb = await getSb();
    const { data, error, count } = await sb
      .from('pending_invoices')
      .select('*', { count: 'exact' })
      .eq('status', 'posted')
      .order('posted_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('[Review] load posted error', error);
      return;
    }
    postedRows = data || [];
    postedTotal = (typeof count === 'number') ? count : postedRows.length;
    renderPostedList();
  }

  function renderPostedList() {
    const container = document.getElementById('postedList');
    if (!container) return;

    const countEl = document.getElementById('revPostedCount');
    if (countEl) countEl.textContent = postedTotal;

    if (postedRows.length === 0) {
      container.innerHTML = '<div class="rev-empty" style="padding:24px 20px">Nothing has been posted to Xero yet.</div>';
      return;
    }

    container.innerHTML = postedRows.map(row => {
      const by = (row.reviewed_by && String(row.reviewed_by).startsWith('system')) ? 'Auto-approved (clean match)' : 'Approved by ' + (row.reviewed_by || 'unknown');
      const amt = (row.final_total != null && row.final_total !== '') ? row.final_total : row.extracted_total;
      return `
      <div class="rev-case" id="rev-posted-${escHtml(row.id)}" style="cursor:default">
        <div class="rev-case-head" style="cursor:default">
          <div class="rev-stamp clean">\u2713</div>
          <div class="rev-case-main">
            <div class="rev-case-ref">Invoice ${escHtml(row.extracted_invoice_number || 'unknown')} \u00b7 ${escHtml(by)}</div>
            <div class="rev-case-title">${escHtml(row.final_vendor || row.extracted_vendor || 'Unknown vendor')}</div>
            <div class="rev-case-sub">${escHtml(row.final_po_reference ? 'PO ' + row.final_po_reference : 'No PO reference')} \u00b7 Posted to Xero at ${fmtDate(row.posted_at)}</div>
          </div>
          <div class="rev-case-meta">
            <span class="rev-amt">${fmtMoney(amt)}</span>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  async function loadRejected() {
    const container = document.getElementById('rejectedList');
    if (!container) return; // index.html hasn't been updated with the new section yet

    const sb = await getSb();
    const { data, error } = await sb
      .from('pending_invoices')
      .select('*')
      .eq('status', 'rejected')
      .order('reviewed_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('[Review] load rejected error', error);
      return;
    }
    rejectedRows = data || [];
    renderRejectedList();
  }

  function renderSummary() {
    const highConf = allRows.filter(r => r.extraction_confidence === 'high').length;
    const lowConf = allRows.filter(r => r.extraction_confidence === 'low').length;
    const cleanMatches = allRows.filter(r => r.match_status === 'clean_match').length;
    const totalValue = allRows.reduce((s, r) => s + (Number(r.extracted_total) || 0), 0);

    document.getElementById('revAwaitingCount').textContent = allRows.length;
    document.getElementById('revCleanCount').textContent = cleanMatches;
    document.getElementById('revLowConfCount').textContent = lowConf;
    document.getElementById('revTotalValue').textContent = fmtMoney(totalValue);

    // Bounced-back count: invoices that were previously approved, sent to Xero, and
    // got kicked back by the poster (review_notes starts with "AUTO-POST"). Separate
    // from the other counts because these need different attention - the PO match
    // itself may be fine, it's the Xero-posting step that failed and needs resolving,
    // often via the contact picker rather than editing the invoice fields.
    const bouncedCount = allRows.filter(r => (r.review_notes || '').startsWith('AUTO-POST')).length;
    const bouncedEl = document.getElementById('revBouncedCount');
    if (bouncedEl) bouncedEl.textContent = bouncedCount;
  }

  function renderList() {
    const container = document.getElementById('reviewList');
    if (allRows.length === 0) {
      container.innerHTML = '<div class="rev-empty">✅ Nothing waiting for review right now.</div>';
      return;
    }
    container.innerHTML = allRows.map(row => renderCase(row)).join('');

    allRows.forEach(row => {
      const el = document.getElementById('rev-' + row.id);
      if (!el) return;
      el.querySelector('.rev-case-head').addEventListener('click', () => el.classList.toggle('open'));

      const approveBtn = el.querySelector('[data-action="approve"]');
      const rejectBtn = el.querySelector('[data-action="reject"]');
      const snoozeBtn = el.querySelector('[data-action="snooze"]');
      const retryBtn = el.querySelector('[data-action="retry-match"]');
      const createSupplierBtn = el.querySelector('[data-action="create-xero-supplier"]');
      const correctDateBtn = el.querySelector('[data-action="correct-date"]');
      const saveNoteBtn = el.querySelector('[data-action="save-note"]');
      const notesTa = document.getElementById('notes-' + row.id);
      if (saveNoteBtn) saveNoteBtn.addEventListener('click', (e) => { e.stopPropagation(); saveNote(row.id, true); });
      if (notesTa) {
        notesTa.addEventListener('click', (e) => e.stopPropagation());
        notesTa.addEventListener('blur', () => saveNote(row.id, false));
      }
      if (approveBtn) approveBtn.addEventListener('click', (e) => { e.stopPropagation(); approveRow(row.id); });
      if (rejectBtn) rejectBtn.addEventListener('click', (e) => { e.stopPropagation(); rejectRow(row.id); });
      if (snoozeBtn) snoozeBtn.addEventListener('click', (e) => { e.stopPropagation(); snoozeRow(row.id, snoozeBtn); });
      if (retryBtn) retryBtn.addEventListener('click', (e) => { e.stopPropagation(); retryMatch(row.id, retryBtn); });
      if (createSupplierBtn) createSupplierBtn.addEventListener('click', (e) => { e.stopPropagation(); createXeroSupplier(row.id, createSupplierBtn); });
      if (correctDateBtn) correctDateBtn.addEventListener('click', (e) => { e.stopPropagation(); correctInvoiceDate(row.id, correctDateBtn); });

      const dateInput = document.getElementById('invdate-' + row.id);
      if (dateInput) dateInput.addEventListener('click', (e) => e.stopPropagation());

      // "View PDF" can appear more than once per card - the invoice's own
      // original, plus one per sibling document from the same email (see
      // renderSiblingsHtml below) - so every match needs its own listener,
      // not just the first one.
      el.querySelectorAll('[data-action="view-pdf"]').forEach(btn => {
        btn.addEventListener('click', (e) => { e.stopPropagation(); viewInvoicePdf(btn.dataset.path, btn); });
      });

      // Xero contact picker buttons - only present when this invoice bounced back
      // from the poster with genuine ambiguity (multiple valid-looking contacts,
      // often a supplier with separate (B)/(CC)/(DD) contacts per payment method).
      el.querySelectorAll('[data-action="pick-contact"]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const rememberEl = document.getElementById('remember-' + row.id);
          const saveDefault = rememberEl ? rememberEl.checked : true;
          pickVendorContact(row.id, btn.dataset.contactId, btn.dataset.contactName, saveDefault, btn);
        });
      });

      initPoTagbox(row);

      // Net / VAT recalculation, and due date following the invoice date.
      const netEl = document.getElementById('net-' + row.id);
      const vatEl = document.getElementById('vat-' + row.id);
      const totEl = document.getElementById('total-' + row.id);
      const invEl = document.getElementById('invdate-' + row.id);
      const dueEl = document.getElementById('duedate-' + row.id);
      const recalc = () => {
        if (netEl.value === '') { totEl.readOnly = false; return; }
        totEl.readOnly = true;
        const t = (parseFloat(netEl.value) || 0) + (parseFloat(vatEl.value) || 0);
        totEl.value = (Math.round(t * 100) / 100).toFixed(2);
      };
      if (netEl && vatEl && totEl) { netEl.addEventListener('input', recalc); vatEl.addEventListener('input', recalc); }
      let dueTouched = false;
      if (dueEl) dueEl.addEventListener('input', () => { dueTouched = true; });
      if (invEl && dueEl) invEl.addEventListener('change', () => {
        if (dueTouched || !invEl.value) return;
        const d = new Date(invEl.value + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 30);
        dueEl.value = d.toISOString().slice(0, 10);
      });
    });
  }

  // ---- Multi-PO tag input ----
  // Lets a single invoice reference more than one PO number (e.g. a supplier's
  // monthly "calloff" invoice that consolidates many small individual orders,
  // each against its own PO, into one bill). Kept as a small vanilla tag input
  // rather than pulling in a UI library, since it's just: type a PO number,
  // press Enter or comma, it becomes a removable chip. The canonical state per
  // row lives in poNumbersState; the visible chips are just a rendering of it.
  const poNumbersState = {};

  function parsePoList(raw) {
    return (raw || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }

  function initPoTagbox(row) {
    const box = document.getElementById('potagbox-' + row.id);
    if (!box) return;
    const initial = row.matched_po_number || row.extracted_po_number || '';
    poNumbersState[row.id] = parsePoList(initial);
    renderPoTagbox(row.id);
  }

  function renderPoTagbox(id) {
    const box = document.getElementById('potagbox-' + id);
    if (!box) return;
    const list = poNumbersState[id] || [];
    box.innerHTML = list.map((po, i) => `
      <span class="rev-po-tag">${escHtml(po)}<button type="button" data-remove-idx="${i}">&times;</button></span>
    `).join('') + `<input type="text" class="rev-po-taginput" id="poinput-${id}" placeholder="${list.length ? '' : 'e.g. 876218'}">`;

    box.querySelectorAll('[data-remove-idx]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.removeIdx);
        poNumbersState[id].splice(idx, 1);
        renderPoTagbox(id);
      });
    });

    const input = document.getElementById('poinput-' + id);
    if (input) {
      input.addEventListener('click', (e) => e.stopPropagation());
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault();
          const val = input.value.trim().replace(/,$/, '');
          if (val && !poNumbersState[id].includes(val)) {
            poNumbersState[id].push(val);
            renderPoTagbox(id);
            const newInput = document.getElementById('poinput-' + id);
            if (newInput) newInput.focus();
          } else {
            input.value = '';
          }
        } else if (e.key === 'Backspace' && !input.value && poNumbersState[id].length) {
          poNumbersState[id].pop();
          renderPoTagbox(id);
          const newInput = document.getElementById('poinput-' + id);
          if (newInput) newInput.focus();
        }
      });
      // Catch a PO number left typed in the box but not yet committed with
      // Enter/comma when the person moves on to another field.
      input.addEventListener('blur', () => {
        const val = input.value.trim();
        if (val && !poNumbersState[id].includes(val)) {
          poNumbersState[id].push(val);
          renderPoTagbox(id);
        }
      });
    }
  }

  function getPoNumbersValue(id) {
    // Pick up anything still sitting uncommitted in the input box too, so
    // clicking Approve/Retry Match immediately after typing (without hitting
    // Enter first) doesn't silently drop it.
    const input = document.getElementById('poinput-' + id);
    const pending = input && input.value.trim() ? [input.value.trim()] : [];
    const list = (poNumbersState[id] || []).concat(pending);
    return list.join(', ');
  }

  function renderApprovedList() {
    const container = document.getElementById('approvedList');
    if (!container) return;

    const countEl = document.getElementById('revApprovedCount');
    if (countEl) countEl.textContent = approvedRows.length;

    if (approvedRows.length === 0) {
      container.innerHTML = '<div class="rev-empty" style="padding:24px 20px">Nothing sitting in approved-but-not-yet-posted right now.</div>';
      return;
    }

    container.innerHTML = approvedRows.map(row => `
      <div class="rev-case" id="rev-approved-${row.id}" style="cursor:default">
        <div class="rev-case-head" style="cursor:default">
          <div class="rev-stamp clean">✓</div>
          <div class="rev-case-main">
            <div class="rev-case-ref">Invoice ${escHtml(row.extracted_invoice_number || 'unknown')} · Approved by ${escHtml(row.reviewed_by || 'unknown')} at ${fmtDate(row.reviewed_at)}</div>
            <div class="rev-case-title">${escHtml(row.final_vendor || row.extracted_vendor || 'Unknown vendor')}</div>
            <div class="rev-case-sub">${escHtml(row.final_po_reference ? 'PO ' + row.final_po_reference : 'No PO reference')} · Waiting to post to Xero</div>
          </div>
          <div class="rev-case-meta">
            <span class="rev-amt">${fmtMoney(row.final_total)}</span>
          </div>
        </div>
        <div style="padding:0 20px 16px">
          <button type="button" class="rev-btn danger" data-action="undo-approve" data-id="${row.id}" style="width:100%">↺ Undo Approval</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-action="undo-approve"]').forEach(btn => {
      btn.addEventListener('click', () => undoApprove(btn.dataset.id, btn));
    });
  }

  async function undoApprove(id, buttonEl) {
    if (!confirm('Undo this approval and send it back to Awaiting Review?')) return;

    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Undoing…';
    }

    const sb = await getSb();
    const { error } = await sb.rpc('unapprove_pending_invoice', { p_id: id });

    if (error) {
      console.error('[Review] undo approve error', error);
      alert(error.message && error.message.includes('already been posted')
        ? 'This invoice has already been posted to Xero and cannot be undone here. Contact Daniel to reverse it.'
        : 'Could not undo this approval. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = '↺ Undo Approval';
      }
      return;
    }

    await loadPending();
  }

  function renderInReviewList() {
    const container = document.getElementById('inReviewList');
    if (!container) return;

    const countEl = document.getElementById('revInReviewCount');
    if (countEl) countEl.textContent = inReviewRows.length;

    if (inReviewRows.length === 0) {
      container.innerHTML = '<div class="rev-empty" style="padding:24px 20px">Nothing tagged for later review right now.</div>';
      return;
    }

    container.innerHTML = inReviewRows.map(row => `
      <div class="rev-case" id="rev-inreview-${row.id}" style="cursor:default">
        <div class="rev-case-head" style="cursor:default">
          <div class="rev-stamp nomatch">🔖</div>
          <div class="rev-case-main">
            <div class="rev-case-ref">Invoice ${escHtml(row.extracted_invoice_number || 'unknown')} · Tagged by ${escHtml(row.snoozed_by || 'unknown')} at ${fmtDate(row.snoozed_at)}</div>
            <div class="rev-case-title">${escHtml(row.extracted_vendor || 'Unknown vendor')}</div>
            <div class="rev-case-sub">${escHtml(row.matched_po_number ? 'Matched to PO ' + row.matched_po_number : 'No PO matched yet')}</div>
          </div>
          <div class="rev-case-meta">
            <span class="rev-amt">${fmtMoney(row.extracted_total)}</span>
          </div>
        </div>
        <div style="padding:0 20px 16px">
          ${row.snooze_note ? `<div class="rev-notes-flag">📝 ${escHtml(row.snooze_note).replace(/\n/g, '<br>')}</div>` : '<div class="rev-notes-flag" style="opacity:.6">No note left</div>'}
          <button type="button" class="rev-btn ask-dan-btn" data-ask-dan="supplier_invoice" data-id="${escHtml(row.id)}" data-label="${escHtml('supplier invoice ' + (row.extracted_invoice_number || '') + ' from ' + (row.extracted_vendor || 'a supplier'))}" style="width:100%;margin-bottom:8px">🤖 Ask the Bot</button>
          <button type="button" class="rev-btn primary" data-action="resume-review" data-id="${row.id}" style="width:100%">↩ Resume Review</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-action="resume-review"]').forEach(btn => {
      btn.addEventListener('click', () => resumeReview(btn.dataset.id, btn));
    });
  }

  async function resumeReview(id, buttonEl) {
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Moving back…';
    }

    const sb = await getSb();
    const { error } = await sb.rpc('unsnooze_pending_invoice', { p_id: id });

    if (error) {
      console.error('[Review] resume review error', error);
      alert('Could not move this back to Awaiting Review. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = '↩ Resume Review';
      }
      return;
    }

    await loadPending();
  }

  async function snoozeRow(id, buttonEl) {
    const notesEl = document.getElementById('notes-' + id);
    const note = notesEl ? notesEl.value : '';

    if (!note.trim()) {
      const confirmed = confirm('No note added - move to In Review without one? (Recommended: add a note first so it\'s clear why this was set aside.)');
      if (!confirmed) return;
    }

    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Moving…';
    }

    const sb = await getSb();
    const { data: { session } } = await sb.auth.getSession();
    const snoozedBy = session?.user?.email || 'unknown';

    const { error } = await sb.rpc('snooze_pending_invoice', {
      p_id: id,
      p_note: note || null,
      p_snoozed_by: snoozedBy
    });

    if (error) {
      console.error('[Review] snooze error', error);
      alert('Could not move this to In Review. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = '🔖 Move to In Review';
      }
      return;
    }

    await loadPending();
  }

  async function createXeroSupplier(id, buttonEl) {
    const row = allRows.find(r => r.id === id);
    if (!row) return;

    const vendorInput = document.getElementById('vendor-' + id);
    const vendor = vendorInput ? vendorInput.value : row.extracted_vendor;

    if (!vendor || vendor.trim().length < 3) {
      alert('Vendor name is missing or too short - fix the Vendor field first, then try again.');
      return;
    }

    if (!confirm(`Create "${vendor}" as an active supplier contact in Xero?\n\nThis only affects Xero - DecoNetwork still needs this supplier added manually there separately.`)) return;

    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Checking Xero…';
    }

    try {
      const res = await fetch(CREATE_XERO_SUPPLIER_WEBHOOK, {
        method: 'POST',
        headers: await window.atamGoWebhookHeaders(),
        body: JSON.stringify({ id, vendor })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Request failed: ' + res.status);

      alert(data.message || (data.created ? 'Created a new Xero supplier contact.' : 'A matching Xero contact already existed - linked instead.'));
      await loadPending();
    } catch (e) {
      console.error('[Review] create xero supplier error', e);
      alert('Could not create/check the Xero contact. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = '🏢 Create Account in Xero';
      }
    }
  }

  // Corrects a misread invoice date directly (e.g. a two-digit year read as the
  // century, "18/09/26" -> wrongly parsed as 2018 instead of 2026). Saves
  // immediately via its own RPC rather than waiting for Approve, since a wrong
  // date is worth fixing the moment it's spotted, independent of the rest of
  // the review. The poster reads extracted_invoice_date/extracted_due_date
  // directly (there's no separate "final" version of the date), so this
  // correction is exactly what will be used once approved. Due date is
  // recalculated as 30 days from the corrected date, same fallback rule the
  // poster itself uses.
  async function correctInvoiceDate(id, buttonEl) {
    const input = document.getElementById('invdate-' + id);
    const newDate = input ? input.value : '';

    if (!newDate) {
      alert('Pick a date first.');
      return;
    }

    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Saving…';
    }

    const sb = await getSb();
    const { data: { session } } = await sb.auth.getSession();
    const correctedBy = session?.user?.email || 'unknown';

    const { error } = await sb.rpc('correct_pending_invoice_date', {
      p_id: id,
      p_invoice_date: newDate,
      p_corrected_by: correctedBy
    });

    if (error) {
      console.error('[Review] correct invoice date error', error);
      alert('Could not save the corrected date. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = '📅 Save Date';
      }
      return;
    }

    await loadPending();
  }

  // Resolves an ambiguous Xero-contact match: sets this invoice's manual override,
  // re-approves it (so tonight's poster picks it straight up), and - when the
  // "remember" checkbox is ticked - saves this as the standing default for every
  // future invoice from this vendor via vendor_xero_contact_override. This is the
  // "will the system recognise which one to match to?" piece Steph asked for.
  async function pickVendorContact(id, contactId, contactName, saveDefault, buttonEl) {
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Saving…';
    }

    const sb = await getSb();
    const { data: { session } } = await sb.auth.getSession();
    const resolvedBy = session?.user?.email || 'unknown';

    const { error } = await sb.rpc('resolve_vendor_xero_contact', {
      p_id: id,
      p_contact_id: contactId,
      p_contact_name: contactName,
      p_save_as_default: saveDefault,
      p_resolved_by: resolvedBy
    });

    if (error) {
      console.error('[Review] resolve vendor contact error', error);
      alert('Could not save this match. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = 'Use "' + contactName + '"';
      }
      return;
    }

    await loadPending();
  }

  function renderRejectedList() {
    const container = document.getElementById('rejectedList');
    if (!container) return;

    const countEl = document.getElementById('revRejectedCount');
    if (countEl) countEl.textContent = rejectedRows.length;

    if (rejectedRows.length === 0) {
      container.innerHTML = '<div class="rev-empty" style="padding:24px 20px">Nothing rejected recently.</div>';
      return;
    }

    container.innerHTML = rejectedRows.map(row => `
      <div class="rev-case" id="rev-rejected-${row.id}" style="cursor:default">
        <div class="rev-case-head" style="cursor:default">
          <div class="rev-stamp vendor">\u2715</div>
          <div class="rev-case-main">
            <div class="rev-case-ref">Invoice ${escHtml(row.extracted_invoice_number || 'unknown')} \u00b7 Rejected by ${escHtml(row.reviewed_by || 'unknown')} at ${fmtDate(row.reviewed_at)}</div>
            <div class="rev-case-title">${escHtml(row.extracted_vendor || 'Unknown vendor')}</div>
            <div class="rev-case-sub">${escHtml(row.review_notes ? row.review_notes : 'No reason given')}</div>
          </div>
          <div class="rev-case-meta">
            <span class="rev-amt">${fmtMoney(row.extracted_total)}</span>
          </div>
        </div>
        <div style="padding:0 20px 16px">
          <button type="button" class="rev-btn" data-action="undo-reject" data-id="${row.id}" style="width:100%">\u21ba Undo Reject</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-action="undo-reject"]').forEach(btn => {
      btn.addEventListener('click', () => undoReject(btn.dataset.id, btn));
    });
  }

  async function undoReject(id, buttonEl) {
    if (!confirm('Undo this rejection and send it back to Awaiting Review?')) return;

    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Undoing\u2026';
    }

    const sb = await getSb();
    const { error } = await sb.rpc('unreject_pending_invoice', { p_id: id });

    if (error) {
      console.error('[Review] undo reject error', error);
      alert('Could not undo this rejection. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = '\u21ba Undo Reject';
      }
      return;
    }

    await loadPending();
  }

  // Same-email sibling documents: two (or more) pending_invoices rows that came
  // from the same email, e.g. a supplier's invoice + a backing sheet arriving
  // as two attachments. source_email_id is NOT identical across attachments of
  // the same email - it's suffixed with a per-attachment index (e.g.
  // "gmail-1a0c87c15e11ab9c-0" and "...-1"). This was discovered and fixed
  // 22 Sept 2026 after Steph reported the WCM&A invoice 163439 / MC0276 archive
  // pair (which have exactly that "-0"/"-1" pattern) never linking despite
  // being the intended test case for this feature. baseEmailId() strips that
  // trailing index so siblings from the same email correctly match on the
  // shared prefix instead of requiring an exact (and never-matching) equality.
  //
  // Rather than teaching the extraction step to guess which attachment is the
  // "real" invoice and fold the other one in as mere context - risky if it
  // ever misjudges a genuine bill as a supporting document - this just
  // surfaces every sibling so whoever's reviewing can see the full picture and
  // cross-reference manually. Approve/reject/matching behaviour for every row
  // is completely unchanged; this is a display-only aid.
  //
  // Scope/limitation: this only finds siblings that are ALSO currently sitting
  // in Awaiting Review (i.e. still inside allRows). If one sibling has already
  // been approved or rejected before you open the other, it won't show up here.
  function baseEmailId(id) {
    if (!id) return null;
    const s = String(id);
    const m = s.match(/^(.*)-\d+$/);
    return m ? m[1] : s;
  }

  function getSiblingRows(row) {
    const base = baseEmailId(row.source_email_id);
    if (!base) return [];
    return allRows.filter(r => r.id !== row.id && baseEmailId(r.source_email_id) === base);
  }

  function renderSiblingsHtml(row) {
    const siblings = getSiblingRows(row);
    if (!siblings.length) return '';
    const n = siblings.length;
    // A sibling with no invoice number and no total is the only kind that might
    // really be a backing sheet; everything else is its own invoice and card.
    const maybeBacking = siblings.filter(s => !s.extracted_invoice_number && !(Number(s.extracted_total) > 0)).length;
    return `
      <details class="rev-siblings" ${n <= 3 ? 'open' : ''} style="background:rgba(56,189,248,0.08);border-left:3px solid #38bdf8;border-radius:6px;padding:8px 12px;margin:8px 0;color:#bae6fd">
        <summary style="cursor:pointer;font-size:13px">📎 ${n} other invoice${n > 1 ? 's' : ''} came in this same email — each is its own invoice with its own card, nothing is merged.</summary>
        ${siblings.map(s => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:6px">
            <span style="font-size:12px;color:#e2e8f0">Invoice ${escHtml(s.extracted_invoice_number || 'unknown')} · ${escHtml(s.extracted_vendor || 'Unknown vendor')}${(s.matched_po_number || s.extracted_po_number) ? ` · PO ${escHtml(s.matched_po_number || s.extracted_po_number)}` : ''} · ${fmtMoney(s.extracted_total)}</span>
            ${s.pdf_url ? `<button type="button" class="rev-btn" data-action="view-pdf" data-path="${escHtml(s.pdf_url)}" style="white-space:nowrap;flex-shrink:0">View PDF</button>` : ''}
          </div>
        `).join('')}
        ${maybeBacking ? `<div style="font-size:12px;margin-top:8px">${maybeBacking} of these has no invoice number or total, so it may be a backing sheet rather than a bill.</div>` : ''}
      </details>`;
  }

  function renderCase(row) {
    const meta = MATCH_META[row.match_status] || MATCH_META.pending;
    const confBadge = row.extraction_confidence === 'low'
      ? '<span class="rev-badge-mini rev-badge-warn">Low confidence, check carefully</span>'
      : row.extraction_confidence === 'medium'
      ? '<span class="rev-badge-mini">Medium confidence</span>'
      : '';

    // Shown under the "How to fix this" list for anything that isn't already a clean
    // match. Re-checks this invoice against the current DecoNetwork PO list on demand,
    // using whatever's currently typed into Vendor / PO Reference below. Useful when a
    // PO was raised or synced after this invoice first arrived.
    const retryMatchButton = row.match_status !== 'clean_match'
      ? `<button type="button" class="rev-btn" data-action="retry-match" style="margin-top:10px;width:100%">↻ Retry Match Against Current POs</button>`
      : '';

    // Date sanity warning: shown whenever extraction_notes flags an implausible
    // extracted_invoice_date (see the extraction workflow's date-sanity check,
    // added 20 Sept 2026). Detected by the same warning glyph the extraction step
    // writes, rather than a dedicated column, to avoid a schema change for what's
    // essentially a display hint.
    const hasDateWarning = (row.extraction_notes || '').includes('Extracted invoice date');
    const dateFixHtml = `
      <div class="rev-field-row">
        <div class="rev-field">
          <label>Invoice Date${hasDateWarning ? ' <span style="font-weight:400;text-transform:none;color:#fbbf24">⚠ looks wrong, check the PDF</span>' : ''}</label>
          <div style="display:flex;gap:8px;align-items:stretch">
            <input type="date" id="invdate-${row.id}" value="${toDateInputValue(row.extracted_invoice_date)}" style="flex:1">
            <button type="button" class="rev-btn" data-action="correct-date" style="white-space:nowrap">📅 Save Date</button>
          </div>
          <div class="rev-po-hint">Saves immediately - doesn't wait for Approve. Due date is recalculated as 30 days from whatever you save here.</div>
        </div>
      </div>`;

    // Bounced back from Xero: this invoice was previously approved and sent to the
    // poster, which kicked it back to awaiting_review with an explanation in
    // review_notes. This is a DIFFERENT failure point to the PO-matching stuff below -
    // the PO match can be perfectly clean and this can still bounce, because it's
    // Xero's own contact list (or the invoice total) that the poster couldn't resolve.
    // Shown first, above the PO-matching explanation, since it's usually the more
    // urgent/recent thing to act on.
    const bouncedBack = (row.review_notes || '').startsWith('AUTO-POST');
    let bounceHtml = '';
    if (bouncedBack) {
      const hasCandidates = Array.isArray(row.xero_contact_candidates) && row.xero_contact_candidates.length > 0;
      const pickerHtml = hasCandidates ? `
        <div class="rev-fix" style="border-color:rgba(167,139,250,0.35);background:rgba(167,139,250,0.06)">
          <div class="rev-fix-label" style="color:#a78bfa">Pick the correct Xero contact</div>
          <p style="font-size:12px;color:#94a3b8;margin:0 0 10px">Often means this supplier has separate Xero contacts per payment method (e.g. BACS vs Direct Debit vs Card) - pick whichever one this invoice should actually be paid through.</p>
          ${row.xero_contact_candidates.map(c => `
            <button type="button" class="rev-btn primary" data-action="pick-contact" data-contact-id="${escHtml(c.contact_id)}" data-contact-name="${escHtml(c.name || '')}" style="width:100%;margin-bottom:6px;text-align:left">Use "${escHtml(c.name)}"</button>
          `).join('')}
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#94a3b8;margin-top:6px">
            <input type="checkbox" id="remember-${row.id}" checked style="width:auto">
            Remember this choice for all future ${escHtml(row.extracted_vendor || 'this vendor')} invoices
          </label>
        </div>` : '';
      bounceHtml = `
        <div class="rev-why" style="border-left-color:#a78bfa;background:rgba(167,139,250,0.08)">
          <div class="rev-why-label" style="color:#a78bfa">🔁 Bounced back from Xero</div>
          <p>${escHtml(row.review_notes)}</p>
        </div>
        ${pickerHtml}`;
    }

    let whyHtml = '';
    if (row.match_status === 'clean_match') {
      const deliveryNote = Number(row.identified_delivery_charge) > 0
        ? ` This includes a ${fmtMoney(row.identified_delivery_charge)} delivery/carriage charge, which was correctly netted out before matching since it isn't on the original PO.`
        : '';
      whyHtml = `<div class="rev-why rev-why-good"><div class="rev-why-label">Looks good</div><p>Vendor and amount both line up with PO ${escHtml(row.matched_po_number)} within tolerance.${deliveryNote} Safe to approve as-is, or adjust anything below first if something looks off.</p></div>`;
    } else if (row.match_status === 'vendor_mismatch') {
      whyHtml = `<div class="rev-why"><div class="rev-why-label">What's wrong</div><p>This invoice is from <b>${escHtml(row.extracted_vendor || 'this vendor')}</b>, but the matched PO (${escHtml(row.matched_po_number)}) is recorded under <b>${escHtml(row.matched_po_vendor || 'a different vendor')}</b> in DecoNetwork. Could be a genuine data-entry error on the PO, or the wrong PO matched.</p></div>
        <div class="rev-fix"><div class="rev-fix-label">How to fix this</div><ol>
          <li>Check the amounts below actually match this PO. If they do, the vendor field in DecoNetwork is likely just wrong.</li>
          <li>Update the <b>Vendor</b> field below to the correct one, then hit <b>Retry Match</b> to confirm it now lines up before approving.</li>
          <li>Separately, flag the PO for correction in <span class="rev-where">DecoNetwork → Business Hub</span> so it's right at the source too. That's a manual step outside this tab.</li>
        </ol>${retryMatchButton}</div>`;
    } else if (row.match_status === 'amount_variance') {
      const ownChargeV = poOwnCharge(row);
      const poCombined = (Number(row.matched_po_sub_total)||0) + (Number(row.matched_po_tax)||0) + ownChargeV;
      const deliveryCharge = Number(row.identified_delivery_charge) || 0;
      // Net out the identified delivery/carriage charge before comparing, same as the
      // backend matching logic already does - otherwise this on-screen variance looks
      // wrong (e.g. shows a "£36 over" gap that's actually just carriage) even when the
      // real match underneath was already correct.
      const invCombinedRaw = (Number(row.extracted_goods)||0) + (Number(row.extracted_vat)||0);
      const onPo = ownChargeV > 0 || carriageAlreadyOnPo(row);
      const carVat = onPo ? 0 : carriageVat(row);
      const invCombined = onPo ? invCombinedRaw : invCombinedRaw - deliveryCharge - carVat;
      const diff = (invCombined - poCombined).toFixed(2);
      const deliveryNote = deliveryCharge > 0
        ? (onPo ? ` (the ${fmtMoney(deliveryCharge)} delivery on the invoice is already on the PO, so it is compared as it stands)`
                : ` (${fmtMoney(deliveryCharge)} identified delivery/carriage charge${carVat > 0 ? ' and its ' + fmtMoney(carVat) + ' VAT' : ''} already netted out of this comparison)`)
        : '';
      whyHtml = `<div class="rev-why"><div class="rev-why-label">What's wrong</div><p>The invoice total${deliveryNote} (${fmtMoney(invCombined)}) is ${diff >= 0 ? fmtMoney(Math.abs(diff)) + ' more than' : fmtMoney(Math.abs(diff)) + ' less than'} PO ${escHtml(row.matched_po_number)}'s value (${fmtMoney(poCombined)}), outside the agreed ±2%/£1 tolerance. Often a carriage charge, discount, or partial delivery not reflected on the original PO.</p></div>
        <div class="rev-fix"><div class="rev-fix-label">How to fix this</div><ol>
          <li>Check the line items below against the PO for what caused the difference: an added charge, a partial delivery, or a genuine pricing change.</li>
          <li>If the PO itself has since been corrected in DecoNetwork, hit <b>Retry Match</b> to re-check against the current figures.</li>
          <li>If the variance is genuine, just approve as-is. The <b>Total to post</b> field below already reflects what was actually invoiced.</li>
          <li>If something looks wrong, correct the fields below before approving, or reject and follow up with the supplier.</li>
        </ol>${retryMatchButton}</div>`;
    } else if (row.match_status === 'duplicate_suspected') {
      whyHtml = `<div class="rev-why"><div class="rev-why-label">Possible duplicate invoice</div><p>${escHtml(row.extraction_notes || ('PO ' + row.matched_po_number + ' appears to already be fully allocated across other invoices in the system - this one would push it over the PO\'s value, which usually means a genuine duplicate rather than a legitimate back order.'))}</p></div>
        <div class="rev-fix"><div class="rev-fix-label">How to check this</div><ol>
          <li>Look up the other invoice(s) already matched to PO ${escHtml(row.matched_po_number)} - check <span class="rev-where">Approved Invoices</span> and the rest of this list for the same PO number.</li>
          <li>If this really is the same invoice sent twice (same amount, same or very similar invoice date), <b>reject this one</b> rather than approving it.</li>
          <li>If it's genuinely a separate delivery/back-order that happens to push the PO over its original value (e.g. a price increase, an extra item), you can still approve it - just double-check the numbers first, since this warning exists specifically to make you look before approving.</li>
        </ol>${retryMatchButton}</div>`;
    } else if (row.match_status === 'no_po_match') {
      whyHtml = `<div class="rev-why"><div class="rev-why-label">What's wrong</div><p>No PO number was found on this invoice, or it didn't match anything in DecoNetwork. This could mean the PO hasn't synced yet, was raised under a different number, or genuinely doesn't exist.</p></div>
        <div class="rev-fix"><div class="rev-fix-label">How to fix this, in order</div><ol>
          <li><b>Check DecoNetwork directly</b> for a PO around this date and amount. If you find one, type its number into <b>PO Reference</b> below, then hit <b>Retry Match</b>. This validates it against the real PO figures rather than just trusting the number.</li>
          <li>If the PO was only just raised, it may not have synced yet (sync runs every 3 hours). Hit <b>Retry Match</b> again a little later.</li>
          <li><b>Only if you've genuinely confirmed no PO exists</b> for this order (checked DecoNetwork yourself, and confirmed with whoever placed it that it was authorised), approve with the PO Reference field left blank. This should be the exception, not the default: every approval without a PO reference is a real gap in the audit trail.</li>
          <li>If it looks wrong or unauthorised, reject and flag to Daniel.</li>
        </ol>${retryMatchButton}</div>`;
    } else {
      whyHtml = `<div class="rev-why"><div class="rev-why-label">Not yet matched</div><p>This invoice hasn't been checked against DecoNetwork POs yet.</p></div>${retryMatchButton}`;
    }

    let lineItemsHtml = '';
    try {
      const items = JSON.parse(row.extracted_line_items || '[]');
      if (items.length) {
        lineItemsHtml = items.map(li =>
          `<div class="rev-li-row"><span>${escHtml(li.description || '')}</span><span>${li.quantity || ''} × ${fmtMoney(li.unit_price)}</span><span>${fmtMoney(li.line_total)}</span></div>`
        ).join('') + qtyTotalRow(items, 'rev-li-row');
      }
    } catch (e) { /* ignore malformed line items */ }

    // Show the identified delivery/carriage charge on the PO side of the comparison
    // too (per Daniel), not just as a note under the invoice-side numbers. The PO
    // itself in DecoNetwork doesn't actually carry a carriage line - this shows what
    // was identified and netted out, alongside the PO's own totals, so both sides of
    // the comparison box are visibly accounting for it rather than it only showing up
    // buried in a sentence under clean-match cases.
    const deliveryCharge = Number(row.identified_delivery_charge) || 0;
    const ownCharge = poOwnCharge(row);
    const carriageOnPo = ownCharge > 0 || carriageAlreadyOnPo(row);
    const ownChargeRow = ownCharge > 0
      ? `<div class="rev-ct-row"><span>Delivery on the PO (ex VAT, its VAT is in the Tax)</span><b>${fmtMoney(ownCharge)}</b></div>`
      : '';
    const deliveryChargeRow = ownCharge > 0 ? '' : deliveryCharge > 0
      ? (carriageOnPo
          ? `<div class="rev-ct-row"><span>Delivery on the invoice (already on the PO)</span><b>${fmtMoney(deliveryCharge)}</b></div>`
          : `<div class="rev-ct-row"><span>Carriage (identified, not on PO)</span><b>${fmtMoney(deliveryCharge)}</b></div>`)
      : '';

    // Totals for each side, so the two cards can be compared at a glance rather than
    // having to add up Sub-total/Tax/Carriage or Goods/VAT by eye. The PO-side total
    // includes the identified carriage charge even though it isn't actually on the
    // PO itself - that's what makes it directly comparable to the invoice total,
    // which already has carriage baked into the Goods figure from extraction.
    const carriageVatAmt = carriageOnPo ? 0 : carriageVat(row);
    const carriageVatRow = carriageVatAmt > 0
      ? `<div class="rev-ct-row"><span>VAT on carriage</span><b>${fmtMoney(carriageVatAmt)}</b></div>`
      : '';
    const poTotal = (Number(row.matched_po_sub_total)||0) + (Number(row.matched_po_tax)||0) + ownCharge + (carriageOnPo ? 0 : deliveryCharge) + carriageVatAmt;
    const invTotal = (Number(row.extracted_goods)||0) + (Number(row.extracted_vat)||0);
    const poTotalRow = `<div class="rev-ct-row" style="border-top:1px solid rgba(255,255,255,0.1);margin-top:8px;padding-top:8px"><span>Total</span><b>${fmtMoney(poTotal)}</b></div>`;
    const invTotalRow = `<div class="rev-ct-row" style="border-top:1px solid rgba(255,255,255,0.1);margin-top:8px;padding-top:8px"><span>Total</span><b>${fmtMoney(invTotal)}</b></div>`;

    // When an invoice is matched against several POs at once (e.g. a supplier's
    // monthly calloff invoice), show each one's own contribution rather than just
    // the combined total - otherwise there's no way to see which POs actually
    // made up the figure above.
    const poBreakdownHtml = (Array.isArray(row.matched_pos_breakdown) && row.matched_pos_breakdown.length > 1)
      ? `<div class="rev-po-breakdown">
          <div class="rev-ct-label" style="margin-bottom:6px">${row.matched_pos_breakdown.length} POs making up this total</div>
          ${row.matched_pos_breakdown.map(p => `<div class="rev-po-breakdown-row"><span>PO ${escHtml(p.po_number)}</span><span>${fmtMoney((Number(p.sub_total)||0) + (Number(p.tax)||0))}</span></div>`).join('')}
        </div>`
      : '';

    // New-supplier flag: no supplier_nominal_mapping row exists for this vendor at
    // all. This is a free (no extra Xero API call) proxy computed once at intake -
    // see Parse Extraction + Match Against POs. The button itself still does a live
    // Xero search before creating anything, so a duplicate can't be created even if
    // the vendor secretly already has a Xero contact without a mapping row.
    // DecoNetwork supplier accounts still need creating manually - there's no API
    // for that on DecoNetwork's side, only Xero exposes one.
    const newSupplierHtml = (row.has_supplier_mapping === false && row.xero_contact_status !== 'found')
      ? `<div class="rev-notes-flag">🏢 New supplier — no nominal mapping or confirmed Xero contact yet.
           <button type="button" class="rev-btn" data-action="create-xero-supplier" style="margin-top:8px;width:100%">🏢 Create Account in Xero</button>
           <div style="margin-top:6px;font-size:11px;color:#94a3b8">Doesn't touch DecoNetwork - that still needs adding manually there. Safe to click even if this vendor might already exist in Xero; it checks first rather than creating a duplicate.</div>
         </div>`
      : (row.xero_contact_status === 'found'
          ? `<div class="rev-notes-flag" style="background:rgba(34,197,94,0.08);border-left-color:#22c55e;color:#bbf7d0">✅ Xero supplier contact confirmed for this vendor.</div>`
          : '');

    const siblingsHtml = renderSiblingsHtml(row);

    // ---- Edit area, laid out like the Sales Invoices tab (12 Oct 2026) ----
    const supplierName = row.final_vendor || row.extracted_vendor || '';
    const supplierConfirmed = row.xero_contact_status === 'found';
    const supplierLine = supplierConfirmed
      ? `<div class="rev-x-current">✅ ${escHtml(supplierName)} <span class="rev-x-hint-inline">confirmed in Xero</span></div>`
      : `<div class="rev-x-current rev-x-warn">⚠ ${escHtml(supplierName || 'No supplier')} <span class="rev-x-hint-inline">${row.has_supplier_mapping === false ? 'new supplier, not in Xero yet' : 'not confirmed in Xero yet, checked again when this is posted'}</span></div>`;

    // Reference-only view of what the extraction read off the invoice.
    let extractedLinesHtml = '';
    try {
      const items = JSON.parse(row.extracted_line_items || '[]');
      if (items.length) {
        extractedLinesHtml = `
          <div class="rev-x-sublabel">Lines read from the invoice <span class="rev-x-hint-inline">reference only, the bill goes to Xero as one line using the amounts below</span></div>
          <div class="rev-x-lines">
            <div class="rev-x-line rev-x-ro rev-x-head"><span>Description</span><span>Qty</span><span>Price</span><span>Total</span></div>
            ${items.map(li => `<div class="rev-x-line rev-x-ro"><span>${escHtml(li.description || '')}</span><span>${escHtml(li.quantity ?? '')}</span><span>${li.unit_price != null ? fmtMoney(li.unit_price) : ''}</span><span>${li.line_total != null ? fmtMoney(li.line_total) : ''}</span></div>`).join('')}
            ${qtyTotalRow(items, 'rev-x-line rev-x-ro')}
          </div>`;
      }
    } catch (e) { /* ignore malformed line items */ }

    const hasNetVatExtracted = row.extracted_goods != null && Number(row.extracted_goods) > 0 && row.extracted_vat != null;
    const netVal = hasNetVatExtracted ? Number(row.extracted_goods) : '';
    const vatVal = hasNetVatExtracted ? Number(row.extracted_vat) : '';
    const totalVal = Number(row.extracted_total) || (hasNetVatExtracted ? Number(row.extracted_goods) + Number(row.extracted_vat) : 0);
    const invDateVal = toDateInputValue(row.extracted_invoice_date);
    let dueDateVal = toDateInputValue(row.extracted_due_date);
    if (!dueDateVal && invDateVal) {
      const dd = new Date(invDateVal + 'T00:00:00Z'); dd.setUTCDate(dd.getUTCDate() + 30);
      dueDateVal = dd.toISOString().slice(0, 10);
    }
    const descText = 'Invoice ' + (row.extracted_invoice_number || '') + ' - PO ' + (row.matched_po_number || '');

    return `
      <div class="rev-case" id="rev-${row.id}">
        <div class="rev-case-head">
          <div class="rev-stamp ${bouncedBack ? 'nomatch' : meta.cls}" ${bouncedBack ? 'style="border-color:#a78bfa;color:#a78bfa;background:rgba(167,139,250,0.1)"' : ''}>${bouncedBack ? '🔁' : meta.stamp}</div>
          <div class="rev-case-main">
            <div class="rev-case-ref">Invoice ${escHtml(row.extracted_invoice_number || 'unknown')} · Received ${fmtDate(row.received_at)}</div>
            <div class="rev-case-title">${escHtml(row.extracted_vendor || 'Unknown vendor')} · ${bouncedBack ? 'Bounced back from Xero' : meta.label}</div>
            <div class="rev-case-sub">${escHtml(row.matched_po_number ? 'Matched to PO ' + row.matched_po_number : 'No PO matched yet')} ${confBadge}</div>
            <div class="rev-note-line" id="noteline-${row.id}" style="${keptNote(row) ? '' : 'display:none;'}margin-top:4px;font-size:12px;color:#bae6fd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%" title="${escHtml(keptNote(row))}">📝 ${escHtml(keptNote(row))}</div>
          </div>
          <button type="button" class="rev-btn ask-dan-btn" data-ask-dan="supplier_invoice" data-id="${escHtml(row.id)}" data-label="${escHtml('supplier invoice ' + (row.extracted_invoice_number || '') + ' from ' + (row.extracted_vendor || 'a supplier'))}" style="padding:5px 10px;font-size:11px;white-space:nowrap" title="Stuck? Ask the Bot to walk you through this invoice">🤖 Ask the Bot</button>
          <div class="rev-case-meta">
            <span class="rev-amt">${fmtMoney(row.extracted_total)}</span>
            ${row.extracted_invoice_date ? fmtDate(row.extracted_invoice_date).split(',')[0] : ''}
          </div>
        </div>

        <div class="rev-case-detail">
          ${row.pdf_url ? `<button type="button" class="rev-btn" data-action="view-pdf" data-path="${escHtml(row.pdf_url)}" style="margin-bottom:14px;width:100%">📄 View Original Invoice</button>` : ''}
          ${siblingsHtml}
          ${bounceHtml}
          ${whyHtml}
          ${row.extraction_notes ? `<div class="rev-notes-flag">📝 ${escHtml(row.extraction_notes)}</div>` : ''}

          <div class="rev-compare">
            <div class="rev-compare-card">
              <div class="rev-ct-label">Matched DecoNetwork PO</div>
              <div class="rev-ct-vendor">${escHtml(row.matched_po_vendor || 'No match')}</div>
              <div class="rev-ct-row"><span>Sub-total</span><b>${fmtMoney(row.matched_po_sub_total)}</b></div>
              <div class="rev-ct-row"><span>Tax</span><b>${fmtMoney(row.matched_po_tax)}</b></div>
              ${ownChargeRow}
              ${deliveryChargeRow}
              ${carriageVatRow}
              ${poTotalRow}
              ${poBreakdownHtml}
            </div>
            <div class="rev-compare-arrow">→</div>
            <div class="rev-compare-card ${row.match_status !== 'clean_match' ? 'mismatch' : ''}">
              <div class="rev-ct-label">Extracted from invoice</div>
              <div class="rev-ct-vendor">${escHtml(row.extracted_vendor || '—')}</div>
              <div class="rev-ct-row"><span>Goods</span><b>${fmtMoney(row.extracted_goods)}</b></div>
              <div class="rev-ct-row"><span>VAT</span><b>${fmtMoney(row.extracted_vat)}</b></div>
              ${invTotalRow}
            </div>
          </div>

          <div class="rev-x-edit">Edit before approving. Nothing reaches Xero until this is approved.</div>

          <div class="rev-x-field">
            <label>Xero supplier</label>
            ${supplierLine}
            <input type="text" id="vendor-${row.id}" value="${escHtml(supplierName)}" placeholder="Supplier name as it is in Xero">
            <details class="rev-x-create">
              <summary>Not in Xero? Create the account</summary>
              <button type="button" class="rev-btn" data-action="create-xero-supplier" style="margin-top:8px;width:100%">🏢 Create Account in Xero</button>
              <div class="rev-x-hint">Checks Xero first so it never creates a duplicate. Doesn't touch DecoNetwork, that still needs adding by hand there.</div>
            </details>
          </div>

          <div class="rev-x-row">
            <div class="rev-x-field">
              <label>Invoice date${hasDateWarning ? ' <span class="rev-x-req">⚠ looks wrong, check the PDF</span>' : ''}</label>
              <input type="date" id="invdate-${row.id}" value="${invDateVal}">
            </div>
            <div class="rev-x-field">
              <label>Due date <span class="rev-x-opt">(30 days after the invoice date unless you change it)</span></label>
              <input type="date" id="duedate-${row.id}" value="${dueDateVal}">
            </div>
          </div>

          <div class="rev-x-row">
            <div class="rev-x-field">
              <label>PO reference <span class="rev-x-opt">(add more than one if this covers several POs)</span></label>
              <div class="rev-po-tagbox" id="potagbox-${row.id}" data-id="${row.id}"></div>
              <div class="rev-x-hint">Type a PO number and press Enter or comma to add it</div>
            </div>
            <div class="rev-x-field">
              <label>Nominal code</label>
              <select id="nominal-${row.id}"><option value="310">310</option></select>
            </div>
          </div>

          ${extractedLinesHtml}

          <div class="rev-x-sublabel">Amounts to post to Xero <span class="rev-x-hint-inline">VAT is posted at 20% input VAT (INPUT2)</span></div>
          <div class="rev-x-lines">
            <div class="rev-x-line rev-x-amt rev-x-head"><span>Description</span><span>Net</span><span>VAT</span><span>Total</span></div>
            <div class="rev-x-line rev-x-amt">
              <span class="rev-x-desc">${escHtml(descText)}</span>
              <input type="number" step="0.01" min="0" class="rev-x-in" id="net-${row.id}" value="${netVal}" placeholder="net">
              <input type="number" step="0.01" min="0" class="rev-x-in" id="vat-${row.id}" value="${vatVal}" placeholder="vat">
              <input type="number" step="0.01" min="0" class="rev-x-in" id="total-${row.id}" value="${totalVal}" ${hasNetVatExtracted ? 'readonly' : ''}>
            </div>
          </div>
          <div class="rev-x-hint" id="amtnote-${row.id}">${hasNetVatExtracted ? 'Total is net plus VAT. Change either and it updates.' : 'No separate net and VAT were read from this invoice, so the total is posted VAT-inclusive and flagged in Xero to check. Fill in net and VAT to post them properly.'}</div>

          <div class="rev-x-field" style="margin-top:14px">
            <label>Review notes <span class="rev-x-opt">(kept with the invoice, including after Move to In Review and Resume)</span></label>
            <textarea id="notes-${row.id}" placeholder="Optional note before approving or rejecting...">${escHtml(keptNote(row))}</textarea>
            <div style="margin-top:6px;display:flex;align-items:center;gap:10px"><button type="button" class="rev-btn" data-action="save-note" style="padding:5px 12px;font-size:12px">Save note</button><span id="notestat-${row.id}" style="font-size:12px;opacity:.8"></span></div>
          </div>

          <div class="rev-actions">
            <button type="button" class="rev-btn ask-dan-btn" data-ask-dan="supplier_invoice" data-id="${escHtml(row.id)}" data-label="${escHtml('supplier invoice ' + (row.extracted_invoice_number || '') + ' from ' + (row.extracted_vendor || 'a supplier'))}" title="Ask the Bot to explain this invoice and walk you through it">🤖 Ask the Bot</button>
            <button type="button" class="rev-btn danger" data-action="reject">Reject</button>
            <button type="button" class="rev-btn" data-action="snooze">🔖 Move to In Review</button>
            <button type="button" class="rev-btn primary" data-action="approve">Approve, ready to post</button>
          </div>
          <div class="rev-post-note">Approved invoices are posted to Xero as draft bills at 5pm (clean matches the system approved itself go in as Authorised). Moving to In Review uses whatever's in the Review notes field as the tag note, and takes it out of this list until you resume it from the In Review section below.</div>
        </div>
      </div>`;
  }

  async function viewInvoicePdf(pdfPath, buttonEl) {
    if (!pdfPath) return;
    const originalLabel = buttonEl ? buttonEl.textContent : null;
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Loading…';
    }
    try {
      const sb = await getSb();
      const { data, error } = await sb.storage.from('invoice-pdfs').createSignedUrl(pdfPath, 300);
      if (error || !data?.signedUrl) throw error || new Error('No signed URL returned');
      window.open(data.signedUrl, '_blank', 'noopener');
    } catch (e) {
      console.error('[Review] view invoice error', e);
      alert('Could not open the original invoice. Check the console.');
    } finally {
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = originalLabel || '\ud83d\udcc4 View Original Invoice';
      }
    }
  }

  async function retryMatch(id, buttonEl) {
    const vendor = document.getElementById('vendor-' + id).value;
    const poRef = getPoNumbersValue(id);
    const row = allRows.find(r => r.id === id);
    if (!row) return;

    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Checking…';
    }

    try {
      const res = await fetch(RETRY_MATCH_WEBHOOK, {
        method: 'POST',
        headers: await window.atamGoWebhookHeaders(),
        body: JSON.stringify({
          id: id,
          vendor: vendor,
          po_number: poRef,
          goods_total: row.extracted_goods,
          vat_total: row.extracted_vat,
          delivery_charges_total: row.identified_delivery_charge || 0
        })
      });
      if (!res.ok) throw new Error('Retry match failed: ' + res.status);
      await loadPending();
    } catch (e) {
      console.error('[Review] retry match error', e);
      alert('Could not re-check this invoice. Check the console.');
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = '↻ Retry Match Against Current POs';
      }
    }
  }

  async function approveRow(id) {
    const row = allRows.find(r => r.id === id);
    if (row && row.match_status === 'duplicate_suspected') {
      const ok = confirm('This invoice is flagged as a possible duplicate - the matched PO already appears fully allocated to other invoices.\n\nAre you sure this is a genuine separate invoice and not a duplicate? Click OK only if you have checked.');
      if (!ok) return;
    }

    const sb = await getSb();
    const { data: { session } } = await sb.auth.getSession();
    const reviewedBy = session?.user?.email || 'unknown';

    const vendor = document.getElementById('vendor-' + id).value;
    const poRef = getPoNumbersValue(id);
    const total = parseFloat(document.getElementById('total-' + id).value) || 0;
    const nominal = document.getElementById('nominal-' + id).value;
    const notes = document.getElementById('notes-' + id).value;
    const netStr = document.getElementById('net-' + id).value;
    const vatStr = document.getElementById('vat-' + id).value;
    const net = netStr !== '' ? parseFloat(netStr) : null;
    const vat = net != null ? (vatStr !== '' ? parseFloat(vatStr) : 0) : null;
    const invDate = document.getElementById('invdate-' + id).value || null;
    const dueDate = document.getElementById('duedate-' + id).value || null;

    if (!(total > 0)) { alert('The total to post must be more than zero.'); return; }

    const { error } = await sb.rpc('approve_pending_invoice_v2', {
      p_id: id,
      p_reviewed_by: reviewedBy,
      p_final_vendor: vendor,
      p_final_nominal_code: nominal,
      p_final_total: total,
      p_final_po_reference: poRef,
      p_review_notes: notes,
      p_final_goods: net,
      p_final_vat: vat,
      p_invoice_date: invDate,
      p_due_date: dueDate
    });
    if (error) { console.error(error); alert('Could not approve. Check the console.'); return; }
    await loadPending();
  }

  // Save a review note on its own (19 Nov 2026, v97). Before, a note typed in the box was only kept by Approve, Reject or Move to In Review,
  // so it was lost on any reload. Saved by the Save note button, and automatically when the box is left. Nothing else on the invoice changes.
  async function saveNote(id, manual) {
    const ta = document.getElementById('notes-' + id);
    const stat = document.getElementById('notestat-' + id);
    if (!ta) return;
    const row = (allRows || []).find(r => String(r.id) === String(id));
    const text = ta.value;
    if (!manual && row && text.trim() === keptNote(row).trim()) return;
    if (stat) { stat.textContent = 'Saving…'; stat.style.color = ''; }
    try {
      const sb = await getSb();
      const { error } = await sb.rpc('save_invoice_note', { p_id: id, p_note: text });
      if (error) throw error;
      if (row) row.review_notes = text.trim() ? text.trim().slice(0, 1000) : (String(row.review_notes || '').startsWith('AUTO-POST') ? row.review_notes : null);
      const line = document.getElementById('noteline-' + id);
      if (line) {
        const k = row ? keptNote(row) : text.trim();
        line.textContent = '📝 ' + k;
        line.title = k;
        line.style.display = k ? '' : 'none';
      }
      if (stat) { stat.textContent = '✓ Saved'; stat.style.color = '#4ade80'; }
    } catch (e) {
      console.error('[Review] save note error', e);
      if (stat) { stat.textContent = 'Could not save. Try again.'; stat.style.color = '#f87171'; }
    }
  }

  async function rejectRow(id) {
    const sb = await getSb();
    const { data: { session } } = await sb.auth.getSession();
    const reviewedBy = session?.user?.email || 'unknown';
    const notes = document.getElementById('notes-' + id).value;

    const { error } = await sb.rpc('reject_pending_invoice', {
      p_id: id,
      p_reviewed_by: reviewedBy,
      p_review_notes: notes
    });
    if (error) { console.error(error); alert('Could not reject. Check the console.'); return; }
    await loadPending();
  }


  // ---------------------------------------------------------------------------
  // Credit notes and other documents (5 Nov 2026). The invoice reader files anything that is not a normal
  // supplier invoice (credit notes, delivery notes, statements, terms and conditions) in unmatched_documents.
  // This tab shows that list. It is read only apart from "Dealt with" / "Put back", which only tick the row.
  // Nothing here is posted to Xero and credit notes are not applied automatically.
  // ---------------------------------------------------------------------------
  const OTHER_KINDS = {
    credit_note:   { label: 'Credit note',         stamp: 'CN', cls: 'vendor' },
    statement:     { label: 'Statement',           stamp: 'S',  cls: 'nomatch' },
    other:         { label: 'Other document',      stamp: '?',  cls: 'nomatch' },
    delivery_note: { label: 'Delivery note',       stamp: 'D',  cls: 'nomatch' },
    terms:         { label: 'Terms and conditions', stamp: 'T', cls: 'nomatch' },
    old_supplier:  { label: 'Supplier not set up (old)', stamp: '!', cls: 'nomatch' }
  };
  const OTHER_ATTENTION = ['credit_note', 'statement', 'other'];

  function otherAttention() {
    return otherRows.filter(r => !r.reviewed && OTHER_ATTENTION.indexOf(r.kind) >= 0).length;
  }

  async function loadOther() {
    const container = document.getElementById('otherList');
    if (!container) return;
    const sb = await getSb();
    const { data, error } = await sb
      .from('unmatched_documents_board')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) {
      console.error('[Review] load other documents error', error);
      container.innerHTML = '<div class="rev-empty" style="padding:24px 20px">Could not load these documents. Check the console.</div>';
      return;
    }
    otherRows = data || [];
    renderOtherList();
  }

  function otherReasonText(r) {
    let t = String(r.reason || '');
    if (/^vendor_not_in_supplier_mapping/i.test(t)) return 'The supplier was not set up when this invoice came in, so it was held back. It was loaded in one go on 13 August.';
    t = t.replace(/^Not identified as a supplier invoice:\s*/i, '');
    return t.length > 330 ? t.slice(0, 330).replace(/\s+\S*$/, '') + '…' : t;
  }

  function otherCard(r) {
    const k = OTHER_KINDS[r.kind] || OTHER_KINDS.other;
    const amt = (r.total_amount != null && r.total_amount !== '') ? fmtMoney(r.total_amount).replace('£-', '-£') : '';
    const docDate = r.document_date ? new Date(r.document_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
    const doneLine = r.reviewed
      ? '<div class="rev-case-sub" style="margin-top:4px">Dealt with by ' + escHtml(r.reviewed_by || 'someone') + (r.reviewed_at ? ' on ' + escHtml(fmtDate(r.reviewed_at)) : '') + (r.review_notes ? ' · ' + escHtml(r.review_notes) : '') + '</div>'
      : '';
    return `
      <div class="rev-case" style="cursor:default">
        <div class="rev-case-head" style="cursor:default">
          <div class="rev-stamp ${k.cls}">${escHtml(k.stamp)}</div>
          <div class="rev-case-main">
            <div class="rev-case-ref">${escHtml(k.label)} · received ${escHtml(fmtDate(r.created_at))}${docDate ? ' · dated ' + escHtml(docDate) : ''}</div>
            <div class="rev-case-title">${escHtml(r.vendor_name || 'Unknown supplier')}</div>
            <div class="rev-case-sub">${escHtml(otherReasonText(r))}</div>
            ${doneLine}
          </div>
          <div class="rev-case-meta" style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
            ${amt ? '<span class="rev-amt">' + escHtml(amt) + '</span>' : ''}
            <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              ${r.pdf_url ? '<button type="button" class="rev-btn" data-oaction="pdf" data-path="' + escHtml(r.pdf_url) + '">📄 View PDF</button>' : ''}
              ${r.reviewed
                ? '<button type="button" class="rev-btn" data-oaction="undo" data-id="' + escHtml(r.id) + '">Put back</button>'
                : '<button type="button" class="rev-btn primary" data-oaction="done" data-id="' + escHtml(r.id) + '">✓ Dealt with</button>'}
            </span>
          </div>
        </div>
      </div>`;
  }

  function otherGroup(title, note, rows, opts) {
    if (!rows.length) return '';
    const bulk = (opts && opts.bulk)
      ? '<div style="margin:0 0 10px"><button type="button" class="rev-btn" data-oaction="bulk" data-kind="' + escHtml(opts.bulk) + '">✓ Mark all ' + rows.length + ' as dealt with</button></div>'
      : '';
    const head = '<div style="font-weight:600;color:#e2e8f0">' + escHtml(title) + ' <span style="color:#94a3b8;font-weight:500">(' + rows.length + ')</span></div>'
      + (note ? '<div class="muted" style="font-size:12px;margin:2px 0 10px">' + escHtml(note) + '</div>' : '');
    if (opts && opts.collapsed) {
      return '<details style="margin:18px 0"><summary style="cursor:pointer;list-style:revert">' + head + '</summary><div style="margin-top:10px">' + bulk + rows.map(otherCard).join('') + '</div></details>';
    }
    return '<div style="margin:0 0 18px">' + head + bulk + rows.map(otherCard).join('') + '</div>';
  }

  function renderOtherList() {
    const container = document.getElementById('otherList');
    if (!container) return;
    const open = otherRows.filter(r => !r.reviewed);
    const done = otherRows.filter(r => r.reviewed);
    const by = k => open.filter(r => r.kind === k);
    const cn = by('credit_note');
    const countEl = document.getElementById('revOtherCount');
    if (countEl) countEl.textContent = open.length;
    const attnEl = document.getElementById('revOtherAttn');
    if (attnEl) attnEl.textContent = otherAttention();
    if (!otherRows.length) {
      container.innerHTML = '<div class="rev-empty" style="padding:24px 20px">Nothing here.</div>';
      return;
    }
    const oldDoneNote = done.length > 40 ? 'The latest 40 of ' + done.length + ' are shown.' : '';
    container.innerHTML =
      (cn.length ? otherGroup('Credit notes', 'Money owed back to us. These are not applied automatically: enter each one in Xero by hand, then press Dealt with.', cn) : '<div class="rev-empty" style="padding:14px 20px;margin-bottom:14px">No credit notes waiting.</div>')
      + otherGroup('Statements and other documents', 'Not invoices. Have a look and tick them off.', by('statement').concat(by('other')))
      + otherGroup('Delivery notes', 'No prices on these, so nothing to pay. Safe to tick off in one go.', by('delivery_note'), { collapsed: true, bulk: 'delivery_note' })
      + otherGroup('Terms and conditions', 'Supplier terms that came with an email. Safe to tick off in one go.', by('terms'), { collapsed: true, bulk: 'terms' })
      + otherGroup('Old: supplier was not set up', 'Invoices from June held back because the supplier was not set up then (no PDF kept). Check Xero for these if you have not already.', by('old_supplier'), { collapsed: true, bulk: 'old_supplier' })
      + otherGroup('Already dealt with', oldDoneNote, done.slice(0, 40), { collapsed: true });
  }

  async function otherAction(btn) {
    const act = btn.dataset.oaction;
    if (act === 'pdf') { await viewInvoicePdf(btn.dataset.path, btn); return; }
    const sb = await getSb();
    let error = null;
    if (act === 'done') {
      ({ error } = await sb.rpc('mark_unmatched_reviewed', { p_ids: [btn.dataset.id], p_note: null }));
    } else if (act === 'undo') {
      ({ error } = await sb.rpc('unmark_unmatched_reviewed', { p_id: btn.dataset.id }));
    } else if (act === 'bulk') {
      const ids = otherRows.filter(r => !r.reviewed && r.kind === btn.dataset.kind).map(r => r.id);
      if (!ids.length) return;
      if (!confirm('Mark all ' + ids.length + ' as dealt with? This only ticks them off. Nothing is posted or deleted, and you can put any of them back.')) return;
      ({ error } = await sb.rpc('mark_unmatched_reviewed', { p_ids: ids.slice(0, 500), p_note: 'Ticked off in bulk' }));
    }
    if (error) { console.error('[Review] other documents action error', error); alert('Could not save that. Check the console.'); return; }
    await loadOther();
    syncTabCounts();
  }

  function initOtherTab() {
    const root = document.getElementById('otherList');
    if (!root || root.dataset.bound) return;
    root.dataset.bound = '1';
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-oaction]');
      if (b) { e.preventDefault(); otherAction(b); }
    });
  }

  // Split POs tab (26 Nov 2026, v101; Steph: group the bills of a PO that is invoiced in parts and tell me when it is all in).
  // Data: database function split_po_groups() (read only). A group is Complete when the bills (goods less delivery, ex VAT) add up to the
  // PO sub total within GBP 1 or 2%. One button approves every open bill of a Complete group together, but only when each of them is
  // clean enough to approve without opening it (needs review, clean or amount match, not low confidence, no date warning). A person
  // presses it; nothing is approved automatically.
  let splitGroups = [];
  async function loadSplit() {
    try {
      const sb = await getSb();
      const { data, error } = await sb.rpc('split_po_groups');
      if (error) throw error;
      splitGroups = Array.isArray(data) ? data : [];
    } catch (e) {
      console.error('[Review] split POs load failed', e);
      splitGroups = [];
    }
    renderSplit();
  }
  function splitOpen(g) { return (g.invoices || []).filter(i => ['awaiting_review', 'in_review', 'approved'].indexOf(i.status) >= 0); }
  function splitEligible(i) {
    return i.status === 'awaiting_review' && (i.match_status === 'clean_match' || i.match_status === 'amount_variance') && i.confidence !== 'low' && !i.date_warn;
  }
  // Only bills still awaiting review need approving. Bills already approved are on their way to Xero, and bills in In review are set aside.
  function splitParts(g) {
    const open = splitOpen(g);
    return {
      awaiting: open.filter(i => i.status === 'awaiting_review'),
      approved: open.filter(i => i.status === 'approved'),
      inreview: open.filter(i => i.status === 'in_review')
    };
  }
  function splitCanApprove(g) {
    const p = splitParts(g);
    return g.state === 'complete' && p.awaiting.length > 0 && p.inreview.length === 0 && p.awaiting.every(splitEligible);
  }
  function splitAttention() { return splitGroups.filter(g => splitOpen(g).some(i => i.status === 'awaiting_review' || i.status === 'in_review')).length; }
  const SPLIT_STATUS = { awaiting_review: 'Needs review', in_review: 'In review', approved: 'Approved, waiting to post', posted: 'Posted to Xero' };
  function renderSplit() {
    const root = document.getElementById('splitList');
    if (!root) return;
    if (!splitGroups.length) {
      root.innerHTML = '<div class="rev-empty" style="padding:24px 20px">No split POs right now. A PO shows here when its bills arrive in more than one part.</div>';
      return;
    }
    root.innerHTML = splitGroups.map(g => {
      const stateChip = g.state === 'complete'
        ? '<span class="rev-badge-mini" style="background:rgba(34,197,94,.15);color:#4ade80">Complete</span>'
        : g.state === 'over'
          ? '<span class="rev-badge-mini rev-badge-warn">More than the PO, check</span>'
          : g.state === 'waiting'
            ? '<span class="rev-badge-mini" style="background:rgba(245,158,11,.15);color:#fbbf24">Waiting for more: ' + fmtMoney(g.remaining) + ' still to come</span>'
            : '<span class="rev-badge-mini">PO total not known</span>';
      const rows = (g.invoices || []).map(i => {
        const flags = [];
        if (i.confidence === 'low') flags.push('Low confidence');
        if (i.date_warn) flags.push('Check the date');
        if (i.match_status === 'duplicate_suspected') flags.push('Possible duplicate');
        if (i.match_status === 'vendor_mismatch') flags.push('Supplier not matched');
        const open = ['awaiting_review', 'in_review', 'approved'].indexOf(i.status) >= 0;
        return '<div class="rev-ct-row" style="align-items:center;gap:10px">'
          + '<span style="flex:1">' + escHtml(i.invoice || 'Invoice') + ' <span class="muted" style="font-size:11px">' + escHtml(SPLIT_STATUS[i.status] || i.status) + (flags.length ? ' · ' + escHtml(flags.join(', ')) : '') + '</span></span>'
          + '<b>' + fmtMoney(i.net) + '</b>'
          + (open ? '<button type="button" class="rev-btn" style="padding:3px 10px;font-size:11px" data-spaction="open" data-id="' + escHtml(i.id) + '" data-status="' + escHtml(i.status) + '">Open</button>' : '')
          + '</div>';
      }).join('');
      const pct = g.po_sub > 0 ? Math.max(0, Math.min(100, Math.round(100 * g.invoiced_net / g.po_sub))) : 0;
      const canApprove = splitCanApprove(g);
      const parts = splitParts(g);
      const approveBtn = canApprove
        ? '<button type="button" class="rev-btn primary" data-spaction="approve" data-po="' + escHtml(g.po) + '" style="margin-top:10px">Check and approve ' + (parts.awaiting.length === 1 ? 'the bill' : 'all ' + parts.awaiting.length + ' bills') + ' waiting</button>'
          + (parts.approved.length ? '<div class="rev-x-hint" style="margin-top:6px">' + parts.approved.length + ' other bill' + (parts.approved.length === 1 ? ' is' : 's are') + ' already approved.</div>' : '')
        : (g.state !== 'complete' ? ''
          : parts.inreview.length
            ? '<div class="rev-x-hint" style="margin-top:8px">This PO is complete, but ' + parts.inreview.length + ' bill' + (parts.inreview.length === 1 ? ' is' : 's are') + ' set aside in In review. Open ' + (parts.inreview.length === 1 ? 'it' : 'them') + ' to carry on.</div>'
          : parts.awaiting.length
            ? '<div class="rev-x-hint" style="margin-top:8px">This PO is complete, but at least one bill needs opening on its own first (low confidence, a date to check, or not a clean enough match). Open them with the buttons above.</div>'
          : parts.approved.length
            ? '<div class="rev-x-hint" style="margin-top:8px;color:#4ade80">This PO is complete and everything is already approved. Nothing left to press: the bills go to Xero at 5pm.</div>'
            : '<div class="rev-x-hint" style="margin-top:8px;color:#4ade80">This PO is complete and everything has been posted to Xero.</div>');
      return '<div class="rev-case" style="padding:14px 16px">'
        + '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">'
        + '<div><b>PO ' + escHtml(g.po) + '</b> · ' + escHtml(g.vendor || 'Supplier') + '</div>'
        + '<div>' + stateChip + '</div></div>'
        + '<div class="muted" style="font-size:12px;margin:6px 0">' + fmtMoney(g.invoiced_net) + ' invoiced of ' + (g.po_sub > 0 ? fmtMoney(g.po_sub) : 'an unknown amount') + ' on the PO (ex VAT) · ' + g.n + ' bill' + (g.n === 1 ? '' : 's') + '</div>'
        + '<div style="height:6px;background:rgba(255,255,255,.08);border-radius:4px;overflow:hidden;margin-bottom:10px"><div style="height:100%;width:' + pct + '%;background:' + (g.state === 'complete' ? '#22c55e' : g.state === 'over' ? '#ef4444' : '#f59e0b') + '"></div></div>'
        + rows + approveBtn + '</div>';
    }).join('');
  }
  async function splitApproveGroup(po, btn) {
    const g = splitGroups.find(x => String(x.po) === String(po));
    if (!g || !splitCanApprove(g)) return;
    const open = splitParts(g).awaiting;
    const sum = open.reduce((s, i) => s + (Number(i.total) || 0), 0);
    if (!confirm('Approve these ' + open.length + ' bills for PO ' + g.po + ' together?\n\n' + open.map(i => i.invoice + '  ' + fmtMoney(i.total)).join('\n') + '\n\nTotal ' + fmtMoney(sum) + '. They will go to Xero at 5pm like any approved bill. You can undo an approval before then.')) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Approving…'; }
    try {
      const sb = await getSb();
      const { data: { session } } = await sb.auth.getSession();
      const reviewedBy = session?.user?.email || 'unknown';
      const { data: rows, error } = await sb.from('pending_invoices').select('*').in('id', open.map(i => i.id));
      if (error) throw error;
      const byId = {};
      (rows || []).forEach(r => { byId[r.id] = r; });
      for (const i of open) {
        const r = byId[i.id];
        if (!r || r.status !== 'awaiting_review') throw new Error('Invoice ' + i.invoice + ' has changed since this page loaded. Nothing more was approved.');
        const hasNetVat = r.extracted_goods != null && Number(r.extracted_goods) > 0 && r.extracted_vat != null;
        const total = Number(r.extracted_total) || (hasNetVat ? Number(r.extracted_goods) + Number(r.extracted_vat) : 0);
        if (!(total > 0)) throw new Error('Invoice ' + i.invoice + ' has no total. Open it and check it.');
        const invDate = toDateInputValue(r.extracted_invoice_date) || null;
        let due = toDateInputValue(r.extracted_due_date) || null;
        if (!due && invDate) { const dd = new Date(invDate + 'T00:00:00Z'); dd.setUTCDate(dd.getUTCDate() + 30); due = dd.toISOString().slice(0, 10); }
        const { error: e2 } = await sb.rpc('approve_pending_invoice_v2', {
          p_id: r.id,
          p_reviewed_by: reviewedBy,
          p_final_vendor: r.final_vendor || r.extracted_vendor || '',
          p_final_nominal_code: '310',
          p_final_total: total,
          p_final_po_reference: r.matched_po_number,
          p_review_notes: 'Approved together as a complete split PO (' + g.po + ')',
          p_final_goods: hasNetVat ? Number(r.extracted_goods) : null,
          p_final_vat: hasNetVat ? Number(r.extracted_vat) : null,
          p_invoice_date: invDate,
          p_due_date: due
        });
        if (e2) throw e2;
      }
    } catch (e) {
      console.error('[Review] approve split PO failed', e);
      alert('Could not approve all of them: ' + (e && e.message ? e.message : 'check the console') + '\nAnything already approved is in Approved, waiting to post.');
    }
    await loadPending();
  }
  function splitOpenInvoice(id, status) {
    const tab = status === 'in_review' ? 'inreview' : status === 'approved' ? 'approved' : 'review';
    showReviewTab(tab);
    const el = document.getElementById('rev-' + id);
    if (el) { el.classList.add('open'); el.scrollIntoView({ block: 'center' }); }
  }
  function initSplitTab() {
    const root = document.getElementById('splitList');
    if (!root || root.dataset.bound) return;
    root.dataset.bound = '1';
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-spaction]');
      if (!b) return;
      e.preventDefault();
      if (b.dataset.spaction === 'open') splitOpenInvoice(b.dataset.id, b.dataset.status);
      else if (b.dataset.spaction === 'approve') splitApproveGroup(b.dataset.po, b);
    });
  }

  // Tabs across the top of the page (same look as the Sales Invoices tab): the four
  // lists live on this one page and only one is shown at a time.
  function syncTabCounts() {
    const counts = { review: allRows.length, inreview: inReviewRows.length, approved: approvedRows.length, rejected: rejectedRows.length, posted: postedTotal, split: splitAttention(), other: otherAttention() };
    Object.keys(counts).forEach(k => {
      const el = document.getElementById('revTabN-' + k);
      if (el) el.textContent = counts[k];
    });
    const attn = document.querySelector('#revTabs .rev-tab[data-tab="review"]');
    if (attn) attn.classList.toggle('rev-tab-attn', counts.review > 0);
    const oa = document.querySelector('#revTabs .rev-tab[data-tab="other"]');
    if (oa) oa.classList.toggle('rev-tab-attn', counts.other > 0);
  }

  function showReviewTab(key) {
    document.querySelectorAll('#revTabs .rev-tab').forEach(b => {
      const on = b.dataset.tab === key;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('#review .rev-pane').forEach(p => { p.hidden = p.dataset.pane !== key; });
    try { sessionStorage.setItem('atamgo_review_tab', key); } catch (e) { /* not remembered */ }
  }

  function initTabs() {
    const bar = document.getElementById('revTabs');
    if (!bar || bar.dataset.bound) return;
    bar.dataset.bound = '1';
    bar.addEventListener('click', e => {
      const b = e.target.closest('.rev-tab');
      if (b) showReviewTab(b.dataset.tab);
    });
    let first = 'review';
    try {
      const saved = sessionStorage.getItem('atamgo_review_tab');
      if (saved && document.querySelector('#revTabs .rev-tab[data-tab="' + saved + '"]')) first = saved;
    } catch (e) { /* use the default */ }
    showReviewTab(first);
  }

  // Keeping the page up to date (19 Nov 2026, v91). The lists used to be loaded once, when the page opened, and never again, so a tab left open
  // all day missed every invoice that arrived after it (Steph: 6 emails sent to GO, nothing to review until Ctrl+Shift+R). Now it reloads
  // when you come back to the tab, every 2 minutes while this page is showing, and from the Refresh buttons. Automatic reloads are skipped
  // while a card is open or someone is typing, because a reload redraws the cards and would lose what they have typed.
  let lastLoad = Date.now();
  let loading = false;
  function reviewPageShowing() {
    const sec = document.getElementById('review');
    return !!(sec && sec.classList.contains('active')) && !document.hidden;
  }
  function personIsWorking() {
    if (document.querySelector('#review .rev-case.open')) return true;
    const a = document.activeElement;
    return !!(a && a.closest && a.closest('#review') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }
  function stampText() {
    const el = document.getElementById('revUpdatedAt');
    if (el) el.textContent = 'Updated ' + new Date(lastLoad).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  async function reloadReview(manual) {
    if (loading) return;
    if (!manual && (!reviewPageShowing() || personIsWorking())) return;
    loading = true;
    const btn = document.getElementById('revRefreshBtn');
    if (btn) btn.disabled = true;
    try { await loadPending(); lastLoad = Date.now(); stampText(); }
    catch (e) { console.error('[Review] refresh failed', e); }
    finally { loading = false; if (btn) btn.disabled = false; }
  }
  function initAutoRefresh() {
    const bar = document.querySelector('#review .rev-toolbar');
    if (bar && !document.getElementById('revRefreshBtn')) {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;align-items:center;gap:10px;margin:8px 0 0 0';
      wrap.innerHTML = '<button type="button" class="rev-btn" id="revRefreshBtn">Refresh</button><span class="muted" id="revUpdatedAt" style="font-size:12px"></span>';
      bar.appendChild(wrap);
      document.getElementById('revRefreshBtn').addEventListener('click', () => reloadReview(true));
    }
    const top = document.getElementById('refreshBtn');
    if (top) top.addEventListener('click', () => { if (reviewPageShowing()) reloadReview(true); });
    setInterval(() => { if (Date.now() - lastLoad > 110000) reloadReview(false); }, 30000);
    const back = () => { if (Date.now() - lastLoad > 60000) reloadReview(false); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) back(); });
    window.addEventListener('focus', back);
    document.addEventListener('click', (e) => { const n = e.target.closest && e.target.closest('.nav-link'); if (n && n.dataset && n.dataset.page === 'review') setTimeout(back, 50); });
    stampText();
  }

  function initWhenVisible() {
    initTabs();
    initOtherTab();
    initSplitTab();
    loadPending().then(() => { lastLoad = Date.now(); initAutoRefresh(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWhenVisible);
  else initWhenVisible();

  window.reviewRefresh = () => reloadReview(true);
})();
