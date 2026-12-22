// Server-Side Pagination Model & Page Correction Helpers
(function initPaginationModule(globalObj) {
  const DEFAULT_PAGE_SIZE = 10;

  function buildPaginationModel({
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
    totalItems = 0,
    totalPages = 0
  }) {
    const safeTotalItems = Math.max(0, Number(totalItems) || 0);
    const safePageSize = Math.max(1, Number(pageSize) || DEFAULT_PAGE_SIZE);
    const computedTotalPages =
      safeTotalItems === 0 ? 0 : Math.max(1, Number(totalPages) || Math.ceil(safeTotalItems / safePageSize));
    const currentPage =
      computedTotalPages === 0 ? 1 : Math.min(Math.max(1, Number(page) || 1), computedTotalPages);

    const startItem = safeTotalItems === 0 ? 0 : (currentPage - 1) * safePageSize + 1;
    const endItem = safeTotalItems === 0 ? 0 : Math.min(currentPage * safePageSize, safeTotalItems);

    const items = [];
    if (computedTotalPages > 0) {
      if (computedTotalPages <= 7) {
        for (let p = 1; p <= computedTotalPages; p += 1) {
          items.push({ type: "page", page: p, isCurrent: p === currentPage });
        }
      } else {
        const windowStart = Math.max(2, currentPage - 1);
        const windowEnd = Math.min(computedTotalPages - 1, currentPage + 1);

        items.push({ type: "page", page: 1, isCurrent: currentPage === 1 });

        if (windowStart > 2) {
          items.push({ type: "ellipsis", key: "left" });
        }

        for (let p = windowStart; p <= windowEnd; p += 1) {
          items.push({ type: "page", page: p, isCurrent: p === currentPage });
        }

        if (windowEnd < computedTotalPages - 1) {
          items.push({ type: "ellipsis", key: "right" });
        }

        items.push({
          type: "page",
          page: computedTotalPages,
          isCurrent: currentPage === computedTotalPages
        });
      }
    }

    return {
      page: currentPage,
      pageSize: safePageSize,
      totalItems: safeTotalItems,
      totalPages: computedTotalPages,
      startItem,
      endItem,
      hasPreviousPage: computedTotalPages > 0 && currentPage > 1,
      hasNextPage: computedTotalPages > 0 && currentPage < computedTotalPages,
      items
    };
  }

  function resolvePageAfterDelete({
    currentPage = 1,
    itemsOnPageBeforeDelete = 0,
    totalItemsBeforeDelete = 0
  }) {
    if (currentPage > 1 && itemsOnPageBeforeDelete <= 1 && totalItemsBeforeDelete > 1) {
      return currentPage - 1;
    }
    return Math.max(1, currentPage);
  }

  const exported = {
    DEFAULT_PAGE_SIZE,
    buildPaginationModel,
    resolvePageAfterDelete
  };

  globalObj.ExpenseTrackerPagination = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
