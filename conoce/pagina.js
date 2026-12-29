// Portada: dos segundos con el logo grande y después cada parte vuela a su lugar en la barra.
{
  const raiz = document.documentElement, portada = document.querySelector('.portada');
  let ido = false;
  const terminar = () => { raiz.classList.remove('intro'); portada.remove(); };
  const volar = () => {
    if (ido) return;
    ido = true;
    const opciones = { duration: 800, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' };
    const vuelos = [['.portada-v', '.marca > img'], ['.portada-nombre', '.marca-nombre']].map(([de, a]) => {
      const e = document.querySelector(de);
      e.style.animation = 'none';
      const x = e.getBoundingClientRect(), y = document.querySelector(a).getBoundingClientRect();
      e.style.transformOrigin = '0 0';
      return e.animate([{ transform: 'none' }, { transform: `translate(${y.left - x.left}px,${y.top - x.top}px) scale(${y.width / x.width},${y.height / x.height})` }], opciones).finished;
    });
    document.querySelector('.portada-desc').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
    portada.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, delay: 150, fill: 'forwards', pseudoElement: '::before' });
    Promise.all(vuelos).then(terminar, terminar);
  };
  if (!raiz.classList.contains('intro')) portada.remove();
  else { portada.addEventListener('click', volar); addEventListener('keydown', volar, { once: true }); setTimeout(volar, 2000); }
}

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

// Pestañas del costado: se levanta la de la sección que está a la vista.
{
  const lomos = [...document.querySelectorAll('.lomos a')], metas = lomos.map(a => document.querySelector(a.hash));
  let actual = lomos[0], espera = false;
  const marcar = () => {
    espera = false;
    const linea = innerHeight * .4, fin = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    let i = fin ? metas.length - 1 : 0;
    if (!fin) metas.forEach((m, k) => { if (m.getBoundingClientRect().top <= linea) i = k; });
    if (lomos[i] === actual) return;
    actual.removeAttribute('aria-current');
    actual = lomos[i];
    actual.setAttribute('aria-current', 'true');
  };
  const pedir = () => { if (!espera) { espera = true; requestAnimationFrame(marcar); } };
  addEventListener('scroll', pedir, { passive: true });
  addEventListener('resize', pedir);
  marcar();
}

// Celulares de muestra: recorren pantallas reales de la app solo mientras están a la vista.
// Cada paso es [imagen, x, y] con el punto que se toca (en %), o [imagen, 'baja'] si la pantalla se desplaza.
{
  const PASOS = {
    hero: [['hero-1', 58, 70], ['hero-2', 49, 52], ['hero-3']],
    vacuna: [['vacuna-1', 18, 21], ['vacuna-2', 80, 95], ['vacuna-3']],
    ficha: [['ficha-1', 'baja'], ['ficha-2', 'baja'], ['ficha-3']],
    hospital: [['hospital-1', 50, 64], ['hospital-2', 75, 28], ['hospital-3']],
    caja: [['caja-1', 36, 52], ['caja-2', 'baja'], ['caja-3', 67, 93], ['caja-4']],
    inventario: [['inventario-1', 90, 50], ['inventario-2']],
    panel: [['panel-2', 'baja'], ['panel-3']],
    viaje: [['viaje-1', 'baja'], ['viaje-2', 33, 79], ['viaje-3']],
    portal: [['portal-1', 75, 49], ['portal-2', 73, 76], ['portal-3', 67, 95], ['portal-4']],
  };
  const RED = [['Sin conexión · trabajando con la copia local'], ['Sin conexión · 3 cambios por subir'], ['Al día · 11:10', true]];
  const ICONO = { pausa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>', sigue: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>' };
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;

  document.querySelectorAll('.celu').forEach(celu => {
    const pantalla = celu.querySelector('.pantalla'), dedo = celu.querySelector('.dedo');
    const pasos = PASOS[celu.dataset.demo], primera = pantalla.querySelector('img');
    const red = celu.querySelector('.red'), filas = red ? [...celu.parentElement.querySelectorAll('li')] : [];
    const lista = celu.dataset.demo === 'vacuna' ? celu.parentElement.querySelector('ol') : null;
    let fotos = [primera], n = 0, reloj, visible = false, pausado = quieto, listo = false;

    const cargar = () => {
      listo = true;
      if (!pasos) return;
      fotos = pasos.map(([nombre], i) => {
        if (!i) return primera;
        const f = new Image(640, 1313);
        f.alt = ''; f.src = `img/cel/${nombre}.webp`;
        dedo.before(f);
        return f;
      });
    };
    const pintar = i => {
      n = i;
      if (red) {
        red.textContent = RED[i][0]; red.classList.toggle('ok', !!RED[i][1]);
        filas.forEach((f, k) => f.classList.toggle('on', k === i));
        return;
      }
      const baja = i > 0 && pasos[i - 1][1] === 'baja';
      fotos.forEach((f, k) => f.classList.toggle('abajo', k === i && baja));
      if (baja) fotos[i].getBoundingClientRect();
      fotos.forEach((f, k) => { f.classList.toggle('ver', k === i); f.classList.toggle('fuera', k !== i); f.classList.remove('abajo'); });
      lista?.classList.toggle('hecho', i === pasos.length - 1);
    };
    const total = red ? RED.length : pasos.length;
    const seguir = () => {
      clearTimeout(reloj);
      if (!visible || pausado) return;
      const ultimo = n === total - 1, toque = !red && typeof pasos[n][1] === 'number' ? pasos[n] : null;
      reloj = setTimeout(async () => {
        if (toque) {
          dedo.style.left = toque[1] + '%'; dedo.style.top = toque[2] + '%';
          dedo.classList.add('toca');
          await new Promise(r => setTimeout(r, 650));
          dedo.classList.remove('toca');
        }
        const sig = ultimo ? 0 : n + 1;
        if (!red) await fotos[sig].decode().catch(() => { });
        pintar(sig); seguir();
      }, ultimo ? 3400 : 1900);
    };

    const boton = document.createElement('button');
    boton.type = 'button'; boton.className = 'pausa';
    const rotulo = () => { boton.innerHTML = pausado ? ICONO.sigue : ICONO.pausa; boton.setAttribute('aria-label', pausado ? 'Reproducir la animación' : 'Pausar la animación'); };
    boton.onclick = () => { pausado = !pausado; rotulo(); seguir(); };
    rotulo(); celu.append(boton);

    if (red) pintar(0);
    if (quieto) lista?.classList.add('hecho');
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !listo) cargar();
      seguir();
    }, { threshold: .25 }).observe(celu);
  });
}
