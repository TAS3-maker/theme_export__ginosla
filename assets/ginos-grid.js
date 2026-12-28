const section = document.querySelector('.ginos-products-section');

if (section && section.querySelector('.ginos-product-grid')) {
  const filters = section.querySelector('.ginos-products-filters');
  const grid = section.querySelector('.ginos-product-grid');
  const productItems = () => [...section.querySelectorAll('.ginos-product-grid__item')];
  const placeQuickViewButton = (item, button = item.querySelector('.ginos-quick-view-trigger')) => {
    const cardWrapper = item.querySelector('.card-wrapper');
    if (!button || !cardWrapper) return;

    let overlay = cardWrapper.querySelector('.ginos-quick-view-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'ginos-quick-view-overlay';
      cardWrapper.append(overlay);
    }
    overlay.append(button);
  };
  const syncQuickViewOverlayHeights = () => {
    section.querySelectorAll('.ginos-quick-view-overlay').forEach((overlay) => {
      const cardInner = overlay.closest('.card-wrapper')?.querySelector('.card__inner');
      if (cardInner) overlay.style.height = `${cardInner.getBoundingClientRect().height}px`;
    });
  };
  const sizeFilter = section.querySelector('[data-ginos-size-filter]');
  const plusFilter = section.querySelector('[data-ginos-plus-filter]');
  const searchInput = document.querySelector('.ginos-header-search input[name="q"]');
  const headingLabel = section.querySelector('[data-ginos-heading-label]');
  const countLabel = section.querySelector('[data-ginos-count]');
  const emptyMessage = section.querySelector('[data-ginos-empty]');
  const loadMoreButton = section.querySelector('[data-ginos-load-more]');
  const loadError = section.querySelector('[data-ginos-error]');
  const categoryLinks = [...document.querySelectorAll('.ginos-category-pills a')];
  const defaultCollectionUrl = section.dataset.collectionUrl;
  const initialHeading = headingLabel.textContent.trim();
  const initialCount = countLabel ? Number(countLabel.textContent.replace(/\D/g, '')) : productItems().length;
  let activeCategory = '';
  let activeCategoryLabel = '';
  let activeTier = '';
  let activeCollectionUrl = defaultCollectionUrl;
  let activeCollectionCount = Number(grid.dataset.productCount) || initialCount;
  let currentPage = Number(grid.dataset.currentPage) || 1;
  let totalPages = Number(grid.dataset.totalPages) || 1;
  let collectionRequest = 0;
  const collectionPageCache = new Map();
  const collectionPageRequests = new Map();
  let loadingMore = false;

  const collectionHandle = (href) => {
    const match = new URL(href, location.origin).pathname.match(/^\/collections\/([^/]+)\/?$/);
    return match ? match[1] : '';
  };

  const updateCategoryNavigation = (category) => {
    categoryLinks.forEach((link) => {
      const handle = collectionHandle(link.href);
      const active = handle && (category ? handle === category : handle === 'all');
      link.classList.toggle('is-active', Boolean(active));
      if (active) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  };

  const priceTileSection = document.querySelector('.ginos-price-section');
  const priceTiles = [...document.querySelectorAll('.ginos-price-tile')];
  const tierCounts = priceTiles
    .map((tile) => ({
      handle: collectionHandle(tile.href),
      count: tile.querySelector('[data-ginos-tier-count]'),
    }))
    .filter((tier) => tier.count);
  const countSuffix = priceTileSection?.dataset.countSuffix || '';
  let countRequest = 0;
  let countController = null;
  const priceRanges = {
    '5-shop': { min: '0', max: '7.50' },
    '10-shop': { min: '7.51', max: '12.50' },
    '15-shop': { min: '12.51' },
  };

  const collectionUrlForTier = (collectionUrl, tier) => {
    const url = new URL(collectionUrl, location.origin);
    url.searchParams.delete('page');
    url.searchParams.delete('section_id');
    url.searchParams.delete('filter.v.price.gte');
    url.searchParams.delete('filter.v.price.lte');

    if (tier) {
      const range = priceRanges[tier];
      if (!range) throw new Error(`No price range is configured for collection "${tier}".`);
      url.searchParams.set('filter.v.price.gte', range.min);
      if (range.max) url.searchParams.set('filter.v.price.lte', range.max);
    }

    return `${url.pathname}${url.search}`;
  };

  const cancelPriceTileCountRequest = () => {
    countRequest += 1;
    countController?.abort();
    countController = null;
    priceTileSection?.removeAttribute('aria-busy');
  };

  const updatePriceTileCounts = async (collectionUrl) => {
    const requestId = ++countRequest;
    if (countController) countController.abort();
    countController = null;

    if (!collectionUrl) {
      tierCounts.forEach(({ count }) => {
        count.textContent = `${count.dataset.defaultCount} ${countSuffix}`.trim();
      });
      priceTileSection?.removeAttribute('aria-busy');
      return;
    }

    const controller = new AbortController();
    countController = controller;
    priceTileSection?.setAttribute('aria-busy', 'true');
    tierCounts.forEach(({ count }) => {
      count.textContent = priceTileSection.dataset.countLoadingLabel;
    });

    try {
      const results = await Promise.all(tierCounts.map(async ({ handle }) => {
        const range = priceRanges[handle];
        if (!range) throw new Error(`No price range is configured for collection "${handle}".`);

        const url = new URL(collectionUrl, location.origin);
        url.search = '';
        url.searchParams.set('view', 'ginos-counts');
        url.searchParams.set('filter.v.price.gte', range.min);
        if (range.max) url.searchParams.set('filter.v.price.lte', range.max);

        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Shopify price count request failed with status ${response.status}.`);
        }

        const result = await response.json();
        if (!Number.isInteger(result.count) || result.count < 0) {
          throw new Error('Shopify price count response did not contain a valid product count.');
        }
        return result.count;
      }));

      if (requestId !== countRequest) return;
      tierCounts.forEach(({ count }, index) => {
        count.textContent = `${results[index]} ${countSuffix}`.trim();
      });
    } catch (error) {
      if (requestId !== countRequest) return;
      console.error(error);
      tierCounts.forEach(({ count }) => {
        count.textContent = priceTileSection.dataset.countErrorLabel;
      });
    } finally {
      if (requestId === countRequest) {
        priceTileSection?.removeAttribute('aria-busy');
        countController = null;
      }
    }
  };

  const parseCollectionGrid = (html, requestedPage) => {
    const documentFragment = new DOMParser().parseFromString(html, 'text/html');
    const sourceGrid = documentFragment.querySelector('#product-grid');

    if (!sourceGrid) {
      throw new Error('Shopify collection response did not contain a product grid.');
    }

    return {
      items: [...sourceGrid.children].filter((item) => item.matches('li')),
      productCount: Number(sourceGrid.dataset.productCount) || 0,
      currentPage: Number(sourceGrid.dataset.currentPage) || requestedPage,
      totalPages: Number(sourceGrid.dataset.totalPages) || 1,
    };
  };

  const fetchCollectionPage = async (collectionUrl, page) => {
    const url = new URL(collectionUrl, location.origin);
    url.searchParams.set('view', 'ginos-grid');
    if (page > 1) url.searchParams.set('page', String(page));
    else url.searchParams.delete('page');

    const cacheKey = url.href;
    if (collectionPageCache.has(cacheKey)) {
      return parseCollectionGrid(collectionPageCache.get(cacheKey), page);
    }

    let request = collectionPageRequests.get(cacheKey);
    if (!request) {
      request = fetch(url, {
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).then((response) => {
        if (!response.ok) {
          throw new Error(`Shopify collection request failed with status ${response.status}.`);
        }

        return response.text();
      });
      collectionPageRequests.set(cacheKey, request);
    }

    try {
      const html = await request;
      collectionPageCache.set(cacheKey, html);
      return parseCollectionGrid(html, page);
    } finally {
      if (collectionPageRequests.get(cacheKey) === request) {
        collectionPageRequests.delete(cacheKey);
      }
    }
  };

  const prepareItems = (items) => {
    items.forEach((item) => {
      item.classList.remove('grid__item', 'scroll-trigger', 'animate--slide-in');
      item.classList.add('ginos-product-grid__item');
      item.removeAttribute('data-cascade');
      item.style.removeProperty('--animation-order');

      const quickAdd = item.querySelector('.quick-add');
      const productLink = item.querySelector('.card__heading a');
      if (quickAdd && productLink) {
        const quickViewButton = document.createElement('button');
        quickViewButton.type = 'button';
        quickViewButton.className = 'button button--secondary ginos-quick-view-trigger';
        quickViewButton.dataset.ginosQuickView = '';
        quickViewButton.dataset.productUrl = productLink.getAttribute('href');
        quickViewButton.setAttribute(
          'aria-label',
          `${section.dataset.quickAddLabel}: ${productLink.textContent.trim()}`
        );
        quickViewButton.textContent = section.dataset.quickAddLabel;
        quickAdd.remove();
        placeQuickViewButton(item, quickViewButton);
      }
    });
    return items;
  };

  productItems().forEach((item) => placeQuickViewButton(item));
  syncQuickViewOverlayHeights();
  window.addEventListener('resize', syncQuickViewOverlayHeights);

  const showLoadError = (error) => {
    console.error(error);
    if (loadError) loadError.hidden = false;
  };

  const updateGrid = () => {
    const selectedSize = sizeFilter ? sizeFilter.value : '';
    const plusOnly = plusFilter ? plusFilter.checked : false;
    const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
    let visibleCount = 0;

    productItems().forEach((item) => {
      const collections = (item.dataset.productCollections || '').split('|').filter(Boolean);
      const sizes = (item.dataset.productSizes || '').split('|').filter(Boolean);
      const matchesCategory = !activeCategory || collections.includes(activeCategory);
      const matchesSize = !selectedSize || sizes.includes(selectedSize);
      const matchesPlusSize = !plusOnly || item.dataset.plusSize === 'true';
      const matchesQuery = !query || item.textContent.toLowerCase().includes(query);
      const visible = matchesCategory && matchesSize && matchesPlusSize && matchesQuery;

      item.hidden = !visible;
      if (visible) visibleCount += 1;
    });

    if (headingLabel) {
      const tier = activeTier.match(/^(\d+)-shop$/);
      headingLabel.textContent = (tier ? `$${tier[1]} shop` : initialHeading)
        + (activeCategoryLabel ? ` · ${activeCategoryLabel}` : '');
    }

    if (countLabel) {
      const hasClientFilters =
        selectedSize ||
        plusOnly ||
        query ||
        (activeCategory && collectionHandle(activeCollectionUrl) !== activeCategory);
      countLabel.textContent = `(${hasClientFilters ? visibleCount : activeCollectionCount})`;
    }

    if (emptyMessage) emptyMessage.hidden = visibleCount > 0;

    updateCategoryNavigation(activeCategory);

    document.querySelectorAll('.ginos-price-tile').forEach((tile) => {
      tile.classList.toggle('is-active', collectionHandle(tile.href) === activeTier);
    });
  };

  const loadCollection = async (
    collectionUrl,
    tier,
    category = activeCategory,
    categoryLabel = activeCategoryLabel
  ) => {
    const requestId = ++collectionRequest;
    loadingMore = false;
    if (loadMoreButton) {
      loadMoreButton.disabled = false;
      loadMoreButton.textContent = loadMoreButton.dataset.label;
    }
    if (loadError) loadError.hidden = true;
    section.setAttribute('aria-busy', 'true');

    try {
      const result = await fetchCollectionPage(collectionUrl, 1);
      if (requestId !== collectionRequest) return;

      grid.replaceChildren(...prepareItems(result.items));
      syncQuickViewOverlayHeights();
      activeCollectionUrl = collectionUrl;
      activeCollectionCount = result.productCount;
      currentPage = result.currentPage;
      totalPages = result.totalPages;
      activeTier = tier;
      activeCategory = category;
      activeCategoryLabel = categoryLabel;
      grid.dataset.productCount = String(activeCollectionCount);
      grid.dataset.currentPage = String(currentPage);
      grid.dataset.totalPages = String(totalPages);
      if (loadMoreButton) {
        loadMoreButton.closest('[data-ginos-pagination]').hidden = currentPage >= totalPages;
      }
      updateGrid();
      return true;
    } catch (error) {
      if (requestId === collectionRequest) {
        showLoadError(error);
        updateGrid();
      }
      return false;
    } finally {
      if (requestId === collectionRequest) section.removeAttribute('aria-busy');
    }
  };

  const loadMore = async () => {
    if (loadingMore || currentPage >= totalPages) return;

    const requestId = collectionRequest;
    const nextPage = currentPage + 1;
    loadingMore = true;
    loadMoreButton.disabled = true;
    loadMoreButton.textContent = loadMoreButton.dataset.loadingLabel;
    if (loadError) loadError.hidden = true;
    section.setAttribute('aria-busy', 'true');

    try {
      const result = await fetchCollectionPage(activeCollectionUrl, nextPage);
      if (requestId !== collectionRequest) return;

      grid.append(...prepareItems(result.items));
      syncQuickViewOverlayHeights();
      activeCollectionCount = result.productCount || activeCollectionCount;
      currentPage = result.currentPage;
      totalPages = result.totalPages;
      grid.dataset.productCount = String(activeCollectionCount);
      grid.dataset.currentPage = String(currentPage);
      grid.dataset.totalPages = String(totalPages);
      loadMoreButton.closest('[data-ginos-pagination]').hidden = currentPage >= totalPages;
      updateGrid();
    } catch (error) {
      if (requestId === collectionRequest) showLoadError(error);
    } finally {
      if (requestId === collectionRequest) {
        loadingMore = false;
        loadMoreButton.disabled = false;
        loadMoreButton.textContent = loadMoreButton.dataset.label;
        section.removeAttribute('aria-busy');
      }
    }
  };

  document.addEventListener('click', (event) => {
    const categoryLink = event.target.closest('.ginos-category-pills a');
    if (categoryLink) {
      const handle = collectionHandle(categoryLink.href);
      if (handle) {
        event.preventDefault();
        const category = handle === 'all' ? '' : handle;
        const categoryLabel = category ? categoryLink.textContent.trim() : '';
        updateCategoryNavigation(category);
        cancelPriceTileCountRequest();
        const collectionRequestPromise = loadCollection(
          collectionUrlForTier(category ? categoryLink.href : defaultCollectionUrl, activeTier),
          activeTier,
          category,
          categoryLabel
        );
        const requestId = collectionRequest;
        void collectionRequestPromise.then((loaded) => {
          if (loaded && requestId === collectionRequest) {
            void updatePriceTileCounts(category ? categoryLink.href : '');
          }
        });
        return;
      }
    }

    const tile = event.target.closest('.ginos-price-tile');
    if (tile) {
      const handle = collectionHandle(tile.href);
      if (/^\d+-shop$/.test(handle)) {
        event.preventDefault();
        const tier = activeTier === handle ? '' : handle;
        const baseCollectionUrl = activeCategory ? activeCollectionUrl : defaultCollectionUrl;
        void loadCollection(collectionUrlForTier(baseCollectionUrl, tier), tier);
        return;
      }
    }

    if (event.target.closest('[data-ginos-load-more]')) {
      event.preventDefault();
      void loadMore();
    }
  });

  document.addEventListener('input', (event) => {
    if (event.target === searchInput) updateGrid();
  });

  document.addEventListener('submit', (event) => {
    if (event.target.matches('.ginos-header-search')) {
      event.preventDefault();
      updateGrid();
    }
  });

  document.addEventListener('change', (event) => {
    if (!section.contains(event.target)) return;

    if (event.target instanceof HTMLSelectElement && event.target.form === filters && event.target.name) {
      filters.requestSubmit();
      return;
    }

    if (event.target === sizeFilter || event.target === plusFilter) updateGrid();
  });

  categoryLinks.forEach((link) => {
    const prefetch = () => {
      const handle = collectionHandle(link.href);
      if (!handle) return;

      const category = handle === 'all' ? '' : handle;
      const collectionUrl = collectionUrlForTier(
        category ? link.href : defaultCollectionUrl,
        activeTier
      );
      void fetchCollectionPage(collectionUrl, 1).catch((error) => console.error(error));
    };

    link.addEventListener('pointerenter', prefetch);
    link.addEventListener('focus', prefetch);
  });

  updateGrid();
}
