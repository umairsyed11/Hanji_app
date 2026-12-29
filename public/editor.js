const $ = (s) => document.querySelector(s);

$('#copy')?.addEventListener('click', async (e) => {
  const input = $('#link');
  try { await navigator.clipboard.writeText(input.value); e.target.textContent = 'Copied'; }
  catch { input.select(); }
});

const form = $('#edit');
if (form) {
  const total = () => {
    const f = form.elements;
    let sum = 0;
    form.querySelectorAll('.item').forEach((r) => {
      sum += Math.round(r.querySelector('[name=i_qty]').value * r.querySelector('[name=i_price]').value * 100);
    });
    const n = (sum + Math.round(sum * f.tax_percent.value / 100)) / 100;
    $('#total').textContent = new Intl.NumberFormat(f.currency.value === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency', currency: f.currency.value, minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    }).format(n);
  };
  let dirty = false;
  form.addEventListener('input', () => { dirty = true; total(); });
  form.addEventListener('submit', () => { dirty = false; });
  form.addEventListener('click', (e) => {
    if (e.target.matches('.rm')) { e.target.closest('.row').remove(); dirty = true; total(); }
    const kind = e.target.dataset.add;
    if (kind) {
      const box = $(kind === 'sec' ? '#secs' : '#items');
      box.append($(`#t-${kind}`).content.cloneNode(true));
      box.lastElementChild.querySelector('input').focus();
    }
  });
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
  $('#del')?.addEventListener('submit', (e) => {
    if (confirm('Delete this proposal? This cannot be undone.')) dirty = false; else e.preventDefault();
  });
}
