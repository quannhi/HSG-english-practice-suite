import * as pdfjsLib from '../vendor/pdfjs/build/pdf.min.mjs';

globalThis.pdfjsLib ||= pdfjsLib;
let viewerModulePromise;

async function viewerModule() {
  viewerModulePromise ||= import('../vendor/pdfjs/web/pdf_viewer.mjs');
  return viewerModulePromise;
}

export async function mountPdfViewer({ container, viewer, blob, page = 1, scale = 'page-width', onPageChange = () => {}, onScaleChange = () => {}, onFindState = () => {} }) {
  const { EventBus, PDFFindController, PDFLinkService, PDFViewer } = await viewerModule();
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/build/pdf.worker.min.mjs', import.meta.url).href;

  const eventBus = new EventBus();
  const linkService = new PDFLinkService({ eventBus, externalLinkTarget: 2, externalLinkRel: 'noopener noreferrer' });
  const findController = new PDFFindController({ eventBus, linkService });
  const pdfViewer = new PDFViewer({ container, viewer, eventBus, linkService, findController });
  linkService.setViewer(pdfViewer);

  const base = new URL('../vendor/pdfjs/', import.meta.url).href;
  const objectUrl = URL.createObjectURL(blob);
  const loadingTask = pdfjsLib.getDocument({
    url: objectUrl,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    isEvalSupported: false
  });
  let pdfDocument;
  try {
    pdfDocument = await loadingTask.promise;
    eventBus.on('pagesinit', () => {
      pdfViewer.currentScaleValue = scale;
      pdfViewer.currentPageNumber = Math.max(1, Math.min(pdfDocument.numPages, Number(page) || 1));
      onPageChange(pdfViewer.currentPageNumber, pdfDocument.numPages);
    });
    eventBus.on('pagechanging', event => onPageChange(event.pageNumber, pdfDocument.numPages));
    eventBus.on('scalechanging', event => onScaleChange(event.scaleValue || event.scale));
    eventBus.on('updatefindmatchescount', event => onFindState({ count: event.matchesCount.total, current: event.matchesCount.current }));
    eventBus.on('updatefindcontrolstate', event => onFindState({ state: event.state, count: event.matchesCount?.total || 0, current: event.matchesCount?.current || 0 }));
    pdfViewer.setDocument(pdfDocument);
    linkService.setDocument(pdfDocument);
    findController.setDocument(pdfDocument);
  } catch (error) {
    try { pdfViewer.setDocument(null); } catch {}
    try { await loadingTask.destroy(); } catch {}
    URL.revokeObjectURL(objectUrl);
    throw error;
  }

  return {
    pageCount: pdfDocument.numPages,
    get page() { return pdfViewer.currentPageNumber; },
    get scaleValue() { return pdfViewer.currentScaleValue; },
    setPage(value) { pdfViewer.currentPageNumber = Math.max(1, Math.min(pdfDocument.numPages, Number(value) || 1)); },
    zoomIn() { pdfViewer.increaseScale(); },
    zoomOut() { pdfViewer.decreaseScale(); },
    fitWidth() { pdfViewer.currentScaleValue = 'page-width'; },
    fitPage() { pdfViewer.currentScaleValue = 'page-fit'; },
    search(query) {
      const value = String(query || '').trim();
      if (!value) {
        eventBus.dispatch('findbarclose', { source: this });
        onFindState({ count: 0, current: 0, cleared: true });
        return;
      }
      eventBus.dispatch('find', { source: this, type: '', query: value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: false, matchDiacritics: false });
    },
    async renderThumbnail(pageNumber, canvas, maxWidth = 96) {
      const pdfPage = await pdfDocument.getPage(pageNumber);
      const baseViewport = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: maxWidth / baseViewport.width });
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.ceil(viewport.width * ratio);
      canvas.height = Math.ceil(viewport.height * ratio);
      canvas.style.width = `${Math.ceil(viewport.width)}px`;
      canvas.style.height = `${Math.ceil(viewport.height)}px`;
      const context = canvas.getContext('2d', { alpha: false });
      await pdfPage.render({ canvas, canvasContext: context, viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] }).promise;
      return canvas;
    },
    async destroy() {
      try { pdfViewer.setDocument(null); } catch {}
      try { pdfViewer.cleanup(); } catch {}
      try { await loadingTask.destroy(); } catch {}
      URL.revokeObjectURL(objectUrl);
    }
  };
}

export async function inspectPdf(blob) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/build/pdf.worker.min.mjs', import.meta.url).href;
  const objectUrl = URL.createObjectURL(blob);
  const base = new URL('../vendor/pdfjs/', import.meta.url).href;
  const loadingTask = pdfjsLib.getDocument({
    url: objectUrl,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    isEvalSupported: false
  });
  try {
    const pdf = await loadingTask.promise;
    const metadata = await pdf.getMetadata().catch(() => null);
    return { pageCount: pdf.numPages, title: metadata?.info?.Title || '' };
  } finally {
    await loadingTask.destroy().catch(() => {});
    URL.revokeObjectURL(objectUrl);
  }
}
