import { lazy } from 'react';
import type { RouteObject } from 'react-router';
import AppLayout from '@/appLayout';
import Overview from './pages/Overview';
const Skills = lazy(() => import('./pages/Skills'));
const Delegation = lazy(() => import('./pages/Delegation'));
const Reads = lazy(() => import('./pages/Reads'));
const Requests = lazy(() => import('./pages/Requests'));
const Ease = lazy(() => import('./pages/Ease'));
const Sessions = lazy(() => import('./pages/Sessions'));
const KpiGuide = lazy(() => import('./pages/KpiGuide'));
const Compare = lazy(() => import('./pages/Compare'));
const Changes = lazy(() => import('./pages/Changes'));
const Users = lazy(() => import('./pages/Users'));
const Patterns = lazy(() => import('./pages/Patterns'));
const SessionDetail = lazy(() => import('./pages/SessionDetail'));
const SearchPage = lazy(() => import('./pages/Search'));
const NotFound = lazy(() => import('./pages/NotFound'));
const Themes = lazy(() => import('./pages/Themes'));
const Value = lazy(() => import('./pages/Value'));
const FollowThrough = lazy(() => import('./pages/FollowThrough'));
const Teams = lazy(() => import('./pages/Teams'));
const Usage = lazy(() => import('./pages/Usage'));
const Quality = lazy(() => import('./pages/Quality'));
const Executive = lazy(() => import('./pages/Executive'));
const UseCases = lazy(() => import('./pages/UseCases'));
const SettingsPage = lazy(() => import('./pages/Settings'));

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Overview />, handle: { showInNavigation: true, label: 'Value overview' } },
      { path: 'skills', element: <Skills />, handle: { showInNavigation: true, label: 'Skills' } },
      { path: 'delegation', element: <Delegation />, handle: { showInNavigation: true, label: 'Delegation' } },
      { path: 'reads', element: <Reads />, handle: { showInNavigation: true, label: 'Read queries' } },
      { path: 'requests', element: <Requests />, handle: { showInNavigation: true, label: 'Requests & actions' } },
      { path: 'ease', element: <Ease />, handle: { showInNavigation: true, label: 'Ease & struggle' } },
      { path: 'sessions/:sid', element: <SessionDetail /> },
      { path: 'search', element: <SearchPage />, handle: { showInNavigation: true, label: 'Conversation search' } },
      { path: 'sessions', element: <Sessions />, handle: { showInNavigation: true, label: 'Session explorer' } },
      { path: 'compare', element: <Compare />, handle: { showInNavigation: true, label: 'Compare' } },
      { path: 'changes', element: <Changes />, handle: { showInNavigation: true, label: 'Record changes' } },
      { path: 'users', element: <Users />, handle: { showInNavigation: true, label: 'User leaderboard' } },
      { path: 'patterns', element: <Patterns />, handle: { showInNavigation: true, label: 'Patterns & reliability' } },
      { path: 'themes', element: <Themes />, handle: { showInNavigation: true, label: 'Request themes' } },
      { path: 'value', element: <Value />, handle: { showInNavigation: true, label: 'Value by skill' } },
      { path: 'followup', element: <FollowThrough />, handle: { showInNavigation: true, label: 'Follow-through' } },
      { path: 'teams', element: <Teams />, handle: { showInNavigation: true, label: 'Teams & agents' } },
      { path: 'executive', element: <Executive />, handle: { showInNavigation: true, label: 'Executive summary' } },
      { path: 'usage', element: <Usage />, handle: { showInNavigation: true, label: 'Credits & tokens' } },
      { path: 'quality', element: <Quality />, handle: { showInNavigation: true, label: 'Answer quality' } },
      { path: 'usecases', element: <UseCases />, handle: { showInNavigation: true, label: 'Use-case KPIs' } },
      { path: 'settings', element: <SettingsPage />, handle: { showInNavigation: true, label: 'Settings' } },
      { path: 'kpis', element: <KpiGuide />, handle: { showInNavigation: true, label: 'KPI guide' } },
      { path: '*', element: <NotFound /> },
    ],
  },
];
