// Pestañas de "Mírala por dentro": clic, flechas izquierda y derecha.
{
  const tabs = [...document.querySelectorAll('[role=tab]')];
  const abrir = tab => tabs.forEach(t => {
    const activa = t === tab;
    t.setAttribute('aria-selected', activa);
    t.tabIndex = activa ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !activa;
  });
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => abrir(t));
    t.addEventListener('keydown', e => {
      const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!paso) return;
      const otra = tabs[(i + paso + tabs.length) % tabs.length];
      abrir(otra); otra.focus();
    });
  });
}
