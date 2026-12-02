(function () {
  'use strict';

  var PRODUCT_ID = 1;

  // ---------- money (integer cents only) ----------

  function formatCents(c) {
    var neg = c < 0;
    var abs = neg ? -c : c;
    var dollars = Math.trunc(abs / 100);
    var cents = abs % 100;
    return (neg ? '-' : '') + '$' + String(dollars) + '.' + String(cents).padStart(2, '0');
  }

  var DOLLAR_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

  // Returns integer cents, or null when the text is not a valid positive dollar amount.
  function parseDollarsToCents(text) {
    var m = DOLLAR_RE.exec(String(text).trim());
    if (!m) return null;
    var frac = (m[2] || '').padEnd(2, '0');
    var cents = Number(m[1] + frac);
    if (!Number.isSafeInteger(cents) || cents < 1) return null;
    return cents;
  }

  // ---------- helpers ----------

  function $(id) { return document.getElementById(id); }

  function currentUser() { return $('user-picker').value; }

  function showError(err) {
    $('message').textContent = err && err.message ? err.message : String(err);
  }

  function clearError() { $('message').textContent = ''; }

  async function api(method, path, body) {
    var res;
    try {
      var headers = { 'X-User-Id': currentUser() };
      var opts = { method: method, headers: headers };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      res = await fetch(path, opts);
    } catch (e) {
      throw new Error('NetworkError: could not reach the server');
    }
    var data;
    try {
      data = await res.json();
    } catch (e) {
      throw new Error('BadResponse: status ' + res.status + ', body is not JSON');
    }
    if (!res.ok) {
      throw new Error((data && data.error ? data.error : 'Error') + ': ' +
        (data && data.message ? data.message : res.status));
    }
    return data;
  }

  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  function button(label, id, secondary) {
    var b = el('button', label, secondary ? 'secondary' : '');
    b.type = 'button';
    b.id = id;
    b.setAttribute('data-testid', id);
    return b;
  }

  function row(id) {
    var r = el('div', null, 'row');
    r.id = id;
    r.setAttribute('data-testid', id);
    return r;
  }

  function span(text, testid) {
    var s = el('span', text);
    if (testid) s.setAttribute('data-testid', testid);
    return s;
  }

  // Disable the button while the action runs, then refresh everything.
  async function act(btn, fn) {
    if (btn) btn.disabled = true;
    try {
      await fn();
      clearError();
    } catch (err) {
      showError(err);
    } finally {
      try { await refresh(); } finally { if (btn && btn.isConnected) btn.disabled = false; }
    }
  }

  // ---------- rendering ----------

  function renderEmpty(container, text) {
    container.replaceChildren(el('p', text, 'empty'));
  }

  function renderPool(pool) {
    $('pool-value').textContent = String(pool.poolQuantity);
  }

  function renderHoldings(items) {
    var c = $('holdings-list');
    if (items.length === 0) return renderEmpty(c, 'No holdings.');
    c.replaceChildren.apply(c, items.map(function (h) {
      var r = row('holding-row-' + h.id);
      r.appendChild(span('Holding #' + h.id));
      r.appendChild(span('Qty ' + h.quantity));
      r.appendChild(span('Unit cost ' + formatCents(h.unitCostCents), 'holding-cost-' + h.id));
      var b = button('List this', 'list-btn-' + h.id);
      b.addEventListener('click', function () {
        act(b, function () { return api('POST', '/holdings/' + h.id + '/list', {}); });
      });
      r.appendChild(b);
      return r;
    }));
  }

  function renderListings(items) {
    var c = $('listings-list');
    if (items.length === 0) return renderEmpty(c, 'No open listings.');
    var me = currentUser();
    c.replaceChildren.apply(c, items.map(function (l) {
      var r = row('listing-row-' + l.id);
      r.appendChild(span('Listing #' + l.id));
      r.appendChild(span('Seller ' + l.sellerId));
      r.appendChild(span('Asking ' + formatCents(l.askingPriceCents), 'listing-asking-' + l.id));
      if (l.sellerId === me) {
        r.appendChild(span('(your listing)'));
        return r;
      }
      var input = el('input');
      input.type = 'text';
      input.id = 'offer-input-' + l.id;
      input.setAttribute('data-testid', 'offer-input-' + l.id);
      input.setAttribute('inputmode', 'decimal');
      input.setAttribute('placeholder', 'Offer in dollars');
      input.setAttribute('aria-label', 'Offer in dollars for listing ' + l.id);
      input.autocomplete = 'off';
      var b = button('Make offer', 'offer-btn-' + l.id);
      var inlineErr = el('span', '', 'inline-error');
      inlineErr.id = 'offer-error-' + l.id;
      inlineErr.setAttribute('data-testid', 'offer-error-' + l.id);
      b.addEventListener('click', function () {
        var cents = parseDollarsToCents(input.value);
        if (cents === null) {
          inlineErr.textContent = 'error: InvalidOfferInput: enter a positive dollar amount with at most 2 decimals, e.g. 20 or 20.50';
          return;
        }
        inlineErr.textContent = '';
        act(b, function () {
          return api('POST', '/listings/' + l.id + '/offers', { offerPriceCents: cents });
        });
      });
      r.appendChild(input);
      r.appendChild(b);
      r.appendChild(inlineErr);
      return r;
    }));
  }

  function renderSellerOffers(items) {
    var c = $('seller-offers-list');
    if (items.length === 0) return renderEmpty(c, 'No pending offers on your listings.');
    c.replaceChildren.apply(c, items.map(function (o) {
      var r = row('seller-offer-row-' + o.id);
      r.appendChild(span('Offer #' + o.id + ' on listing #' + o.listingId));
      r.appendChild(span('Buyer ' + o.buyerId));
      r.appendChild(span('Offer ' + formatCents(o.offerPriceCents), 'offer-price-' + o.id));
      r.appendChild(span('Unit cost ' + formatCents(o.unitCostCents), 'offer-cost-' + o.id));
      if (o.offerPriceCents <= o.unitCostCents) {
        var badge = el('span', 'below cost', 'badge-below-cost');
        badge.setAttribute('data-testid', 'below-cost-' + o.id);
        r.appendChild(badge);
      }
      var acc = button('Accept', 'accept-btn-' + o.id);
      var dec = button('Decline', 'decline-btn-' + o.id, true);
      acc.addEventListener('click', function () {
        dec.disabled = true;
        act(acc, async function () {
          try {
            var sale = await api('POST', '/offers/' + o.id + '/accept', {});
            renderSale(sale);
          } finally {
            dec.disabled = false;
          }
        });
      });
      dec.addEventListener('click', function () {
        acc.disabled = true;
        act(dec, async function () {
          try {
            await api('POST', '/offers/' + o.id + '/decline', {});
          } finally {
            acc.disabled = false;
          }
        });
      });
      r.appendChild(acc);
      r.appendChild(dec);
      return r;
    }));
  }

  function renderBuyerOffers(items) {
    var c = $('buyer-offers-list');
    if (items.length === 0) return renderEmpty(c, 'No pending offers.');
    c.replaceChildren.apply(c, items.map(function (o) {
      var r = row('buyer-offer-row-' + o.id);
      r.appendChild(span('Offer #' + o.id));
      r.appendChild(span('Listing #' + o.listingId));
      r.appendChild(span('Offer ' + formatCents(o.offerPriceCents), 'buyer-offer-price-' + o.id));
      return r;
    }));
  }

  function saleLine(dl, label, value, testid, extraClass) {
    var dt = el('dt', label);
    var dd = el('dd', value);
    dd.setAttribute('data-testid', testid);
    dd.id = testid;
    if (extraClass) dd.classList.add(extraClass);
    dl.appendChild(dt);
    dl.appendChild(dd);
    return dd;
  }

  function renderSale(sale) {
    var card = $('sale-card');
    card.hidden = false;
    var h = el('h2', 'Sale confirmed');
    var dl = el('dl');
    saleLine(dl, 'Sale price', formatCents(sale.salePriceCents), 'sale-price');
    saleLine(dl, 'Unit cost', formatCents(sale.unitCostCents), 'sale-unit-cost');
    saleLine(dl, 'Profit', formatCents(sale.profitCents), 'sale-profit');

    var feeDd = el('dd');
    var feeValue = el('span', formatCents(sale.feeCents));
    feeValue.id = 'fee-value';
    feeValue.setAttribute('data-testid', 'fee-value');
    feeDd.appendChild(feeValue);
    if (sale.profitCents <= 0) {
      feeValue.classList.add('fee-highlight');
      var label = el('span', sale.profitCents < 0 ? 'No fee: sold at a loss' : 'No fee: no profit', 'loss-label');
      label.id = 'loss-label';
      label.setAttribute('data-testid', 'loss-label');
      feeDd.appendChild(label);
    }
    dl.appendChild(el('dt', 'Fee'));
    dl.appendChild(feeDd);

    saleLine(dl, 'Net to seller', formatCents(sale.netToSellerCents), 'sale-net');
    var declined = Array.isArray(sale.autoDeclinedOfferIds) ? sale.autoDeclinedOfferIds.length : 0;
    saleLine(dl, 'Offers auto-declined', String(declined), 'sale-auto-declined');
    card.replaceChildren(h, dl);
  }

  // ---------- refresh ----------

  async function refresh() {
    try {
      var results = await Promise.all([
        api('GET', '/products/' + PRODUCT_ID + '/pool'),
        api('GET', '/holdings'),
        api('GET', '/listings?status=open'),
        api('GET', '/offers?role=seller'),
        api('GET', '/offers?role=buyer'),
      ]);
      renderPool(results[0]);
      renderHoldings(results[1]);
      renderListings(results[2]);
      renderSellerOffers(results[3]);
      renderBuyerOffers(results[4]);
    } catch (err) {
      showError(err);
    }
  }

  // ---------- wiring ----------

  $('buy-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var raw = $('buy-qty').value.trim();
    var quantity = /^\d+$/.test(raw) ? Number(raw) : raw;
    act($('buy-btn'), async function () {
      var h = await api('POST', '/products/' + PRODUCT_ID + '/buy', { quantity: quantity });
      $('buy-result').textContent = 'Bought ' + h.quantity + ' at ' + formatCents(h.unitCostCents) +
        ' each. Total ' + formatCents(h.totalCostCents) + '.';
    });
  });

  $('user-picker').addEventListener('change', function () {
    var card = $('sale-card');
    card.replaceChildren();
    card.hidden = true;
    $('buy-result').textContent = '';
    clearError();
    refresh();
  });

  refresh();
})();
