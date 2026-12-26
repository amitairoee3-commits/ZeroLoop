(() => {
  const ids = [
    'annual-goal', 'tax-rate', 'expenses', 'billable-hours',
    'weeks-off', 'project-name', 'est-hours', 'buffer-pct', 'rush-mode'
  ];

  const el = (id) => document.getElementById(id);
  const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');

  function loadFromHash() {
    if (!location.hash || location.hash.length < 2) return;
    const params = new URLSearchParams(location.hash.slice(1));
    for (const id of ids) {
      if (!params.has(id)) continue;
      const input = el(id);
      if (input.type === 'checkbox') {
        input.checked = params.get(id) === '1';
      } else {
        input.value = params.get(id);
      }
    }
  }

  function buildShareUrl() {
    const params = new URLSearchParams();
    for (const id of ids) {
      const input = el(id);
      params.set(id, input.type === 'checkbox' ? (input.checked ? '1' : '0') : input.value);
    }
    return location.href.split('#')[0] + '#' + params.toString();
  }

  function calculate() {
    const annualGoal = Math.max(0, Number(el('annual-goal').value) || 0);
    const taxRate = Math.min(0.7, Math.max(0, (Number(el('tax-rate').value) || 0) / 100));
    const annualExpenses = Math.max(0, (Number(el('expenses').value) || 0) * 12);
    const billableHrsWk = Math.max(1, Number(el('billable-hours').value) || 1);
    const workingWeeks = Math.max(1, 52 - Math.min(50, Math.max(0, Number(el('weeks-off').value) || 0)));

    const grossNeeded = (annualGoal / Math.max(0.15, 1 - taxRate)) + annualExpenses;
    const annualHours = billableHrsWk * workingWeeks;
    const rawHourly = grossNeeded / annualHours;
    const hourlyRate = Math.ceil(rawHourly / 5) * 5;

    const estHours = Math.max(1, Number(el('est-hours').value) || 1);
    const bufferPct = Number(el('buffer-pct').value) || 0;
    const rush = el('rush-mode').checked;
    const bufferedHours = Math.ceil(estHours * (1 + bufferPct / 100));
    const subtotal = bufferedHours * hourlyRate;
    const totalQuote = Math.ceil((rush ? subtotal * 1.25 : subtotal) / 25) * 25;
    const deposit = Math.round(totalQuote * 0.5);
    const taxReserve = Math.round(totalQuote * taxRate);

    el('buffer-label').textContent = bufferPct + '%';
    el('out-hourly').textContent = fmt(hourlyRate) + '/hr';
    el('out-day').textContent = 'Day rate (8h): ' + fmt(hourlyRate * 8);
    el('out-quote').textContent = fmt(totalQuote);
    el('out-deposit').textContent = fmt(deposit);
    el('out-tax').textContent = fmt(taxReserve);
    el('out-hours').textContent = bufferedHours + 'h';

    const title = (el('project-name').value || 'Client Project').trim();
    el('quote-preview').textContent = [
      'Project: ' + title,
      'Estimated Scope: ' + estHours + 'h base + ' + bufferPct + '% buffer = ' + bufferedHours + 'h' + (rush ? ' (rush delivery +25%)' : ''),
      'Fixed Fee: ' + fmt(totalQuote) + ' USD (rate basis: ' + fmt(hourlyRate) + '/hr)',
      'Payment Schedule: ' + fmt(deposit) + ' (50% deposit to start) / ' + fmt(totalQuote - deposit) + ' on delivery',
      'Validity: 14 days. Extra scope billed at ' + fmt(hourlyRate) + '/hr via written change order.'
    ].join('\n');
  }

  function showToast(msg) {
    const t = el('toast');
    t.textContent = msg;
    setTimeout(() => { if (t.textContent === msg) t.textContent = ''; }, 2400);
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(okMsg);
    } catch {
      showToast('Copy unavailable in this frame — select text manually.');
    }
  }

  loadFromHash();
  calculate();

  el('calc-form').addEventListener('input', calculate);
  el('copy-quote').addEventListener('click', () => copyText(el('quote-preview').textContent, 'Quote copied!'));
  el('copy-link').addEventListener('click', () => copyText(buildShareUrl(), 'Shareable link copied!'));
})();
