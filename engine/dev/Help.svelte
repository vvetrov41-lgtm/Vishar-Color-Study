<script lang="ts">
  import { APP_NAME } from '../src/core/appname';
  // Help sheet: a native <dialog> with the five sections; the one for the current screen is open.
  // Esc and the backdrop close it through onclose(); the opener gets focus back when it unmounts.
  import { i18n, t } from './i18n.svelte';
  import { HELP_SECTIONS, HELP_SECTION_TITLE, helpContent, type HelpSection } from './locales/help';

  interface Props {
    section: HelpSection;
    installed: boolean;
    showAbout?: boolean;
    onclose(): void;
  }

  let { section, installed, showAbout = false, onclose }: Props = $props();

  let dlg = $state<HTMLDialogElement>();
  let aboutTitle = $state<HTMLHeadingElement>();

  const groups = $derived(
    HELP_SECTIONS.map((key) => ({
      key,
      title: HELP_SECTION_TITLE[key][i18n.lang],
      items: helpContent(key),
    })),
  );

  $effect(() => {
    const d = dlg;
    if (!d) return;
    const opener = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    if (showAbout && aboutTitle) {
      aboutTitle.focus({ preventScroll: true });
      aboutTitle.scrollIntoView({ block: 'start' });
    }
    return () => {
      if (d.open) d.close();
      opener?.focus?.();
    };
  });

  function onCancel(e: Event) {
    // Esc: keep the dialog under the parent's control, then ask it to close.
    e.preventDefault();
    onclose();
  }

  function onBackdrop(e: MouseEvent) {
    // A click on the dialog element itself (not on its content) is a click on the backdrop.
    if (e.target === dlg) onclose();
  }
</script>

<dialog
  bind:this={dlg}
  class="help"
  aria-labelledby="help-title"
  oncancel={onCancel}
  onclick={onBackdrop}
>
  <header class="head">
    <h2 id="help-title">{t('intro.open')}</h2>
    <button type="button" class="close" aria-label={t('stage.exitFull')} title={t('stage.exitFull')} onclick={onclose}>×</button>
  </header>

  <div class="body">
    {#each groups as group (group.key)}
      <details class="sec" name="help-sec" open={group.key === section}>
        <summary>{group.title}</summary>

        {#each group.items as item}
          <section class="item">
            <h3>{item.title}</h3>
            {#each item.paras as p}
              <p>{p}</p>
            {/each}
          </section>
        {/each}

        {#if group.key === 'photo' && !installed}
          <section class="item install">
            <h3>{t('intro.4.title')}</h3>
            <p>{t('intro.4.text')}</p>
            <p>{t('intro.4.ios')}</p>
            <p>{t('intro.4.android')}</p>
            <p>{t('intro.4.browser')}</p>
          </section>
        {/if}
      </details>
    {/each}
    <footer class="about">
      <picture><source srcset="wordmark-white.webp" media="(prefers-color-scheme: dark)" /><img src="wordmark-black.webp" alt="Vishar" width="900" height="600" loading="lazy" /></picture>
      <p>{APP_NAME} · {t('about.version')} {__ENGINE_VERSION__}</p>
      <p>{t('start.private')}</p>
      <h3 tabindex="-1" bind:this={aboutTitle}>{t('about.project')}</h3>
      <p>{t('about.development')}</p>
      <p>{t('about.feedback')}</p>
      <div class="about-links">
        <a href="https://www.instagram.com/vladimir_vishar/" target="_blank" rel="noopener noreferrer">{t('about.instagram')}: @vladimir_vishar</a>
        <a href="https://vishartattoo.com/" target="_blank" rel="noopener noreferrer">{t('about.website')}: vishartattoo.com</a>
      </div>
    </footer>
  </div>
</dialog>

<style>
  .about { text-align: center; color: var(--muted); font-size: 13px; }
  .about img { width: 180px; height: auto; }
  .about h3 { margin: 16px 0 6px; font-size: 15px; color: var(--fg); }
  .about p { line-height: 1.45; }
  .about-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 14px; }
  .about-links a { display: inline-flex; align-items: center; min-height: 32px; color: var(--accent); text-decoration: underline; overflow-wrap: anywhere; }
  dialog.help {
    /* Bottom sheet on narrow screens. */
    position: fixed;
    inset: auto 0 0 0;
    margin: 0;
    width: 100%;
    max-width: 100%;
    max-height: 70dvh;
    height: auto;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 16px 16px 0 0;
    background: var(--bg);
    color: var(--fg);
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
  }
  dialog.help[open] {
    display: flex;
  }
  dialog.help::backdrop {
    background: rgb(0 0 0 / 0.45);
  }

  /* Side panel on wide landscape screens. */
  @media (min-width: 700px) and (orientation: landscape) {
    dialog.help {
      inset: 0 0 0 auto;
      width: min(420px, 100%);
      max-width: none;
      max-height: 100dvh;
      height: 100dvh;
      border-radius: 0;
      border-width: 0 0 0 1px;
    }
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 8px 4px 16px;
    border-bottom: 1px solid var(--line);
    flex: 0 0 auto;
  }
  .head h2 {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 600;
  }
  .close {
    min-width: 44px;
    min-height: 44px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--card);
    color: var(--fg);
    font-size: 1.4rem;
    line-height: 1;
    cursor: pointer;
  }

  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 0 16px 24px;
    -webkit-overflow-scrolling: touch;
  }

  .sec {
    border-bottom: 1px solid var(--line);
  }
  .sec > summary {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding: 8px 0;
    cursor: pointer;
    font-weight: 600;
    list-style-position: inside;
    color: var(--fg);
  }
  .sec > summary::marker {
    color: var(--accent);
  }

  .item {
    padding: 4px 0 12px;
  }
  .item h3 {
    margin: 4px 0 4px;
    font-size: 0.98rem;
    font-weight: 600;
    color: var(--fg);
  }
  .item p {
    margin: 0 0 6px;
    line-height: 1.45;
    color: var(--muted);
  }
  .install {
    margin-top: 4px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--card);
  }
  .install h3 {
    color: var(--accent);
  }
</style>
