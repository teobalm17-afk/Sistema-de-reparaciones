/* @refresh reload */
import { render } from 'solid-js/web';
import { Router, type RouteDefinition } from '@solidjs/router';
import './index.css';
import { AuthProvider } from './lib/auth';
import { ZonaPrivada, protegida } from './componentes/Guardas';
import { MODULOS } from './modulos';
import Login from './paginas/Login';
import NoEncontrado from './paginas/NoEncontrado';

const rutas: RouteDefinition[] = [
  { path: '/login', component: Login },
  {
    path: '/',
    component: ZonaPrivada,
    children: [
      ...MODULOS.map((m) => ({ path: m.ruta, component: protegida(m) })),
      { path: '*404', component: NoEncontrado },
    ],
  },
];

render(
  () => (
    <AuthProvider>
      <Router>{rutas}</Router>
    </AuthProvider>
  ),
  document.getElementById('root')!,
);
