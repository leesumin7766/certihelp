'use client';

/**
 * Opens the browser print dialog ("대상: PDF로 저장"). The document title is set to the summary
 * title first, because browsers use it as the default file name of the saved PDF.
 */
export function PrintButton({ title }: { title: string }) {
  function onClick() {
    const previous = document.title;
    document.title = title;
    window.print();
    document.title = previous;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="pdf-download"
      data-print-hide
      className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 print:hidden"
    >
      PDF 다운로드
    </button>
  );
}
