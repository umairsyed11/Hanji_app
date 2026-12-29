import { totals, money, status, hasUnpublished } from './proposals.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Plain text to safe HTML: blank lines make paragraphs, "- " lines make bullets.
function prose(s) {
  let out = '', list = false;
  for (const raw of String(s ?? '').split('\n')) {
    const line = raw.trim();
    const bullet = /^[-•*]\s+/.test(line);
    if (list && !bullet) { out += '</ul>'; list = false; }
    if (!line) continue;
    if (bullet) {
      if (!list) { out += '<ul>'; list = true; }
      out += `<li>${esc(line.replace(/^[-•*]\s+/, ''))}</li>`;
    } else out += `<p>${esc(line)}</p>`;
  }
  return out + (list ? '</ul>' : '');
}
const when = (d) => new Date(d).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
}) + ' IST';

export function page({ title, user, body, cls = '', script = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<meta name="robots" content="noindex">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;600;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css"></head><body class="${cls}">
${cls === 'client' ? '' : `<header class="bar"><a class="logo" href="/">HaanJi</a><nav>${user
    ? `<a href="/proposals">Proposals</a><a href="/connect">Connect Claude</a>
       <form method="post" action="/logout"><button class="link">Log out</button></form>`
    : '<a href="/login">Log in</a><a class="btn small" href="/signup">Sign up</a>'}</nav></header>`}
<main>${body}</main>${script}</body></html>`;
}

export const landing = () => page({ title: 'HaanJi: proposals that get a yes', body: `
<section class="hero"><h1>Tell Claude about the client call. Send a proposal they can say yes to.</h1>
<p>Claude writes the proposal. HaanJi turns it into a live link, shows you when the client opens it, and records their acceptance.</p>
<p><a class="btn" href="/signup">Create your account</a></p></section>
<section class="three">
<div><h2>Claude drafts it</h2><p>Paste your call notes into your own Claude and ask for a proposal. It lands here as a draft.</p></div>
<div><h2>You check it</h2><p>Change the wording, scope or prices. Totals and GST are worked out for you. Nothing reaches a client until you publish.</p></div>
<div><h2>The client accepts</h2><p>They open one link on any phone and accept. The agreed version is locked for both of you.</p></div>
</section>` });

export const auth = (mode, error, v = {}) => page({ title: mode === 'signup' ? 'Sign up' : 'Log in', body: `
<form class="card narrow" method="post"><h1>${mode === 'signup' ? 'Create your account' : 'Log in'}</h1>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
${mode === 'signup' ? `<label>Business name<input name="business" required maxlength="100" value="${esc(v.business)}"></label>` : ''}
<label>Email<input type="email" name="email" required maxlength="200" autocomplete="email" value="${esc(v.email)}"></label>
<label>Password<input type="password" name="password" required minlength="8" maxlength="200" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}"></label>
<button class="btn">${mode === 'signup' ? 'Create account' : 'Log in'}</button>
<p class="muted">${mode === 'signup' ? 'Have an account? <a href="/login">Log in</a>' : 'New here? <a href="/signup">Create an account</a>'}</p></form>` });

const pill = (p) => `<span class="pill ${status(p).toLowerCase()}">${status(p)}</span>`;

export function dashboard(user, rows) {
  const won = {};
  for (const p of rows) if (p.accepted_at) won[p.live.currency] = (won[p.live.currency] || 0) + totals(p.live).total;
  const wonText = Object.entries(won).map(([c, n]) => money(n, c)).join(' + ') || money(0, 'INR');
  const waiting = rows.filter((p) => p.live && !p.accepted_at).length;
  return page({ title: 'Proposals', user, body: `
<div class="head"><h1>Proposals</h1><form method="post" action="/proposals"><button class="btn">New proposal</button></form></div>
${rows.length ? `<p class="summary"><b>${esc(wonText)}</b> accepted, <b>${waiting}</b> waiting on a client</p>
<ul class="rows">${rows.map((p) => `<li><a href="/proposals/${p.id}"><span class="what"><b>${esc(p.draft.title)}</b>
<span class="muted">${esc(p.draft.client_name)}${p.source === 'claude' ? ', drafted by Claude' : ''}</span></span>
<span class="muted views">${p.live ? `${p.views} view${p.views === 1 ? '' : 's'}` : ''}</span>
<span class="amt">${esc(money(totals(p.live || p.draft).total, (p.live || p.draft).currency))}</span>${pill(p)}</a></li>`).join('')}</ul>`
    : `<div class="card empty"><h2>No proposals yet</h2><p>Connect Claude, then type something like this in a chat:</p>
<blockquote>Create a proposal in HaanJi for Sharma Sweets: a 5-page website at ₹45,000 plus product photos at ₹12,000, 18% GST, 3 weeks, half paid upfront.</blockquote>
<p><a class="btn" href="/connect">Connect Claude</a></p></div>`}` });
}

const sectionRow = (s = {}) => `<div class="row sec"><input name="s_heading" aria-label="Section heading" placeholder="Heading" maxlength="160" value="${esc(s.heading)}">
<button type="button" class="link rm">Remove</button><textarea name="s_body" aria-label="Section text" rows="4" maxlength="5000" placeholder="Start a line with - for a bullet">${esc(s.body)}</textarea></div>`;
const itemRow = (i = {}) => `<div class="row item"><input name="i_desc" aria-label="Item" placeholder="Item" maxlength="300" value="${esc(i.description)}">
<input name="i_qty" aria-label="Quantity" type="number" min="0" max="100000" step="any" value="${esc(i.qty ?? 1)}">
<input name="i_price" aria-label="Unit price" type="number" min="0" max="1000000000" step="any" placeholder="Price" value="${esc(i.price)}">
<button type="button" class="link rm">Remove</button></div>`;

export function editor(user, p, base, notice, error) {
  const d = p.draft;
  const link = `${base}/p/${p.slug}`;
  if (p.accepted_at) return page({ title: d.title, user, body: `
<div class="head"><h1>${esc(p.live.title)}</h1>${pill(p)}</div>
<p>Accepted by <b>${esc(p.accepted_by)}</b> on ${when(p.accepted_at)}. This version is locked. <a href="${esc(link)}">Open client page</a></p>
${doc(p, user.business)}` });
  const t = totals(d);
  return page({ title: d.title, user, script: '<script src="/editor.js"></script>', body: `
<div class="head"><h1>${esc(d.title)}</h1>${pill(p)}</div>
${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ''}${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
${p.live ? `<div class="card share"><label>Client link<input id="link" readonly value="${esc(link)}"></label>
<button type="button" class="btn ghost" id="copy">Copy</button><a class="btn ghost" href="${esc(link)}" target="_blank" rel="noopener">Open</a>
<p class="muted">${p.views ? `${p.views} view${p.views === 1 ? '' : 's'}, last on ${when(p.last_viewed_at)}` : 'Not opened yet'}${hasUnpublished(p) ? '. <b>You have changes the client cannot see yet.</b>' : ''}</p></div>` : ''}
<form method="post" class="edit" id="edit">
<div class="two"><label>Title<input name="title" required maxlength="160" value="${esc(d.title)}"></label>
<label>Client<input name="client_name" required maxlength="120" value="${esc(d.client_name)}"></label></div>
<label>Introduction<textarea name="intro" rows="4" maxlength="3000">${esc(d.intro)}</textarea></label>
<fieldset><legend>Scope</legend><div id="secs">${d.sections.map(sectionRow).join('')}</div>
<button type="button" class="link add" data-add="sec">Add section</button></fieldset>
<fieldset><legend>Pricing</legend><div id="items">${d.items.map(itemRow).join('')}</div>
<button type="button" class="link add" data-add="item">Add item</button>
<div class="two"><label>Currency<select name="currency">${['INR', 'USD', 'EUR', 'GBP'].map((c) => `<option${c === d.currency ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
<label>Tax / GST %<input name="tax_percent" type="number" min="0" max="100" step="any" value="${esc(d.tax_percent)}"></label></div>
<p class="total">Total <b id="total">${esc(money(t.total, d.currency))}</b></p></fieldset>
<label>Timeline<textarea name="timeline" rows="3" maxlength="1500">${esc(d.timeline)}</textarea></label>
<label>Terms<textarea name="terms" rows="4" maxlength="3000">${esc(d.terms)}</textarea></label>
<div class="actions"><button class="btn" name="do" value="publish">${p.live ? 'Save and update client page' : 'Save and publish'}</button>
<button class="btn ghost" name="do" value="save">Save draft</button></div></form>
<div class="danger">${p.live ? `<form method="post" action="/proposals/${p.id}/unpublish"><button class="link">Take client page offline</button></form>` : ''}
<form method="post" action="/proposals/${p.id}/delete" id="del"><button class="link">Delete proposal</button></form></div>
<template id="t-sec">${sectionRow()}</template><template id="t-item">${itemRow()}</template>` });
}

function doc(p, business) {
  const d = p.live, t = totals(d);
  return `<article class="paper">${p.accepted_at ? '<div class="stamp" aria-hidden="true">Haan ji!</div>' : ''}
<p class="from">${esc(business)}</p><h1>${esc(d.title)}</h1><p class="for">Prepared for ${esc(d.client_name)}</p>
${prose(d.intro)}
${d.sections.map((s) => `<h2>${esc(s.heading)}</h2>${prose(s.body)}`).join('')}
${d.items.length ? `<h2>Pricing</h2><table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>
${d.items.map((i) => `<tr><td>${esc(i.description)}</td><td>${esc(i.qty)}</td><td>${esc(money(Math.round(i.qty * i.price * 100) / 100, d.currency))}</td></tr>`).join('')}</tbody>
<tfoot>${d.tax_percent ? `<tr><td colspan="2">Subtotal</td><td>${esc(money(t.subtotal, d.currency))}</td></tr>
<tr><td colspan="2">Tax (${esc(d.tax_percent)}%)</td><td>${esc(money(t.tax, d.currency))}</td></tr>` : ''}
<tr class="grand"><td colspan="2">Total</td><td>${esc(money(t.total, d.currency))}</td></tr></tfoot></table>` : ''}
${d.timeline ? `<h2>Timeline</h2>${prose(d.timeline)}` : ''}${d.terms ? `<h2>Terms</h2>${prose(d.terms)}` : ''}</article>`;
}

export function client(p, error) {
  return page({ title: `${p.live.title}, ${p.business}`, cls: 'client', body: `${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
${doc(p, p.business)}
${p.accepted_at ? `<div class="card done"><h2>Accepted</h2><p>${esc(p.accepted_by)} accepted this proposal on ${when(p.accepted_at)}.</p></div>`
    : `<form class="card" method="post" action="/p/${esc(p.slug)}/accept"><h2>Ready to go ahead?</h2>
<input type="hidden" name="version" value="${p.version}">
<label>Your full name<input name="name" required maxlength="120" autocomplete="name"></label>
<label class="check"><input type="checkbox" name="agree" value="yes" required> I accept this proposal, including its price and terms</label>
<button class="btn">Accept proposal</button>
<p class="muted">Questions? Write to <a href="mailto:${esc(p.email)}">${esc(p.email)}</a></p></form>`}
<p class="muted foot">Sent with HaanJi</p>` });
}

export const connect = (user, url) => page({ title: 'Connect Claude', user, script: '<script src="/editor.js"></script>', body: `
<h1>Connect Claude</h1><div class="card share"><label>Your private MCP link<input id="link" readonly value="${esc(url)}"></label>
<button type="button" class="btn ghost" id="copy">Copy</button>
<p class="muted">Treat this like a password. Anyone who has it can read and edit your proposals.</p></div>
<ol class="steps"><li>Open Claude in a browser and go to Customize, then Connectors.</li>
<li>Choose Add, then Custom, then Web. Name it HaanJi, paste the link above and add it. No login or key is needed.</li>
<li>Start a new chat, make sure HaanJi is switched on, and ask:
<blockquote>Create a proposal in HaanJi for Sharma Sweets: a 5-page website at ₹45,000 plus product photos at ₹12,000, 18% GST, 3 weeks, half paid upfront.</blockquote></li>
<li>Open <a href="/proposals">Proposals</a>. The draft is there, ready to edit and publish.</li></ol>
<form method="post" action="/connect/reset"><button class="link">Replace this link</button> <span class="muted">The old one stops working at once.</span></form>` });

export const message = (title, text, user) => page({ title, user, body: `<div class="card narrow"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Go to HaanJi</a></p></div>` });
