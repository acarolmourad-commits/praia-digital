(() => {
  'use strict';
  const form = document.getElementById('form-ocupacao-periodo');
  const total = document.getElementById('periodo-total');
  const blocked = document.getElementById('periodo-bloqueadas');
  const booked = document.getElementById('periodo-reservadas');
  const result = document.getElementById('periodo-resultado');
  const error = document.getElementById('periodo-erro');
  const percent = new Intl.NumberFormat('pt-BR', {style: 'percent', maximumFractionDigits: 1});
  document.getElementById('periodo-calcular').disabled = false;

  form.addEventListener('input', () => {
    for (const field of [blocked, booked]) {
      field.setCustomValidity('');
      field.removeAttribute('aria-invalid');
      const description = field.getAttribute('aria-describedby');
      if (error && description) {
        const hints = description.split(/\s+/).filter(id => id && id !== error.id);
        if (hints.length) field.setAttribute('aria-describedby', hints.join(' '));
        else field.removeAttribute('aria-describedby');
      }
    }
    if (error) error.textContent = '';
    result.value = '';
  });

  function showError(field, message) {
    field.setCustomValidity(message);
    // A previously cached copy of the page may not have the inline message yet.
    if (!error) {
      form.reportValidity();
      return;
    }
    field.setAttribute('aria-invalid', 'true');
    const hints = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    field.setAttribute('aria-describedby', [...new Set([...hints, error.id])].join(' '));
    error.textContent = message;
    field.focus();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const available = total.valueAsNumber - blocked.valueAsNumber;
    if (available < 0) {
      showError(blocked, 'Os bloqueios não podem superar as noites do período.');
      return;
    } else if (booked.valueAsNumber > available) {
      showError(booked, 'As reservas não podem superar as noites disponíveis para venda.');
      return;
    }
    if (!form.reportValidity()) return;
    if (available === 0) {
      result.value = 'Todas as noites estavam bloqueadas. A ocupação fica sem base de cálculo.';
      return;
    }
    result.value = 'Noites disponíveis para venda: ' + available +
      '. Noites reservadas: ' + booked.valueAsNumber +
      '. Ocupação do período: ' + percent.format(booked.valueAsNumber / available) + '.';
  });
})();
