/**
 * After Univer mounts, inject Start / Formulas / Data tab buttons
 * into the left side of Univer's toolbar row. Clicking a tab uses
 * Univer's internal ribbon service to switch toolbar content.
 */

const TABS = [
  { id: "ribbon.start", label: "Start" },
  { id: "ribbon.formulas", label: "Formulas" },
  { id: "ribbon.data", label: "Data" },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UniverInstance = any;

export function injectRibbonTabs(
  container: HTMLElement,
  univer: UniverInstance,
): () => void {
  let disposed = false;
  let cleanupFn: (() => void) | null = null;

  const observer = new MutationObserver(() => {
    if (disposed) return;
    const toolbar = container.querySelector<HTMLElement>(
      '[data-u-comp="ribbon-toolbar"]',
    );
    if (!toolbar) return;
    observer.disconnect();
    void doInject(toolbar, univer).then((fn) => {
      cleanupFn = fn;
    });
  });

  const toolbar = container.querySelector<HTMLElement>(
    '[data-u-comp="ribbon-toolbar"]',
  );
  if (toolbar) {
    void doInject(toolbar, univer).then((fn) => {
      cleanupFn = fn;
    });
  } else {
    observer.observe(container, { childList: true, subtree: true });
  }

  return () => {
    disposed = true;
    observer.disconnect();
    cleanupFn?.();
  };
}

async function doInject(
  toolbar: HTMLElement,
  univer: UniverInstance,
): Promise<() => void> {
  if (toolbar.querySelector(".ribbon-inline-tabs")) return () => {};

  // Dynamically import IRibbonService identifier from @univerjs/ui
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let ribbonService: any = null;
  try {
    const { IRibbonService } = await import("@univerjs/preset-sheets-core");
    const injector = univer.__getInjector();
    ribbonService = injector.get(IRibbonService);
  } catch {
    // IRibbonService not available
  }

  const tabsDiv = document.createElement("div");
  tabsDiv.className = "ribbon-inline-tabs";

  const buttons: HTMLButtonElement[] = [];

  function setActive(idx: number) {
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].dataset.active = i === idx ? "true" : "false";
    }
  }

  for (let i = 0; i < TABS.length; i++) {
    const tab = TABS[i];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ribbon-inline-tab";
    btn.textContent = tab.label;
    btn.dataset.active = i === 0 ? "true" : "false";

    btn.addEventListener("click", () => {
      setActive(i);
      if (ribbonService?.setActivatedTab) {
        ribbonService.setActivatedTab(tab.id);
      }
    });

    buttons.push(btn);
    tabsDiv.appendChild(btn);
  }

  toolbar.insertBefore(tabsDiv, toolbar.firstChild);

  // Subscribe to tab changes to keep highlight in sync
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let sub: any = null;
  if (ribbonService?.activatedTab$) {
    sub = ribbonService.activatedTab$.subscribe((tabId: string) => {
      const idx = TABS.findIndex((t) => t.id === tabId);
      if (idx >= 0) setActive(idx);
    });
  }

  return () => {
    sub?.unsubscribe?.();
    tabsDiv.remove();
  };
}
