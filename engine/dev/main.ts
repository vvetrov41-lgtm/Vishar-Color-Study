import { mount } from 'svelte';
import App from './App.svelte';
import { isNative } from './native';
import { IOS_BUILD } from '../src/core/appname';

// The iOS shell ships the files inside the app, so it needs no offline cache.
if ('serviceWorker' in navigator && import.meta.env.PROD && !IOS_BUILD && !isNative()) {
  // A new version takes over as soon as it is installed (skipWaiting + claim): reload once so
  // the page runs it too, instead of the old code until the next launch. Not on first install.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js', { scope: './' }).then((r) => r.update()).catch((e) => console.warn('SW registration failed', e));
}

export default mount(App, { target: document.getElementById('app')! });
