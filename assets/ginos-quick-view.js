const ginosQuickViewSection = document.querySelector('.ginos-products-section, .ginos-quick-view-config');

if (ginosQuickViewSection) {
  const dialog = document.createElement('dialog');
  const productRequests = new Map();
  let activeTrigger = null;
  let requestId = 0;

  dialog.className = 'ginos-quick-view-dialog';
  document.body.append(dialog);

  const copy = {
    add: ginosQuickViewSection.dataset.quickViewAddLabel,
    close: ginosQuickViewSection.dataset.quickViewCloseLabel,
    color: ginosQuickViewSection.dataset.quickViewColorLabel,
    error: ginosQuickViewSection.dataset.quickViewErrorMessage,
    loading: ginosQuickViewSection.dataset.quickViewLoadingLabel,
    select: ginosQuickViewSection.dataset.quickViewSelectLabel,
    shipping: ginosQuickViewSection.dataset.quickViewShippingNote,
    ships: ginosQuickViewSection.dataset.quickViewShipsNote,
    size: ginosQuickViewSection.dataset.quickViewSizeLabel,
    soldOut: ginosQuickViewSection.dataset.quickViewSoldOutLabel,
  };

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);

  const getProduct = (trigger) => {
    const productUrl = new URL(trigger.dataset.productUrl, location.origin);
    productUrl.pathname = `${productUrl.pathname.replace(/\/$/, '')}.js`;
    productUrl.search = '';
    const cacheKey = productUrl.href;

    if (!productRequests.has(cacheKey)) {
      const request = fetch(productUrl, { headers: { Accept: 'application/json' } })
        .then((response) => {
          if (!response.ok) {
            throw new Error(`Quick view product request failed with status ${response.status}.`);
          }
          return response.json();
        })
        .then((product) => {
          if (!Array.isArray(product.variants) || product.variants.length === 0) {
            throw new Error('Quick view product response did not contain variants.');
          }
          return product;
        })
        .catch((error) => {
          if (productRequests.get(cacheKey) === request) productRequests.delete(cacheKey);
          throw error;
        });

      productRequests.set(cacheKey, request);
      if (productRequests.size > 12) {
        productRequests.delete(productRequests.keys().next().value);
      }
    }

    return productRequests.get(cacheKey);
  };

  const prefetchProduct = (trigger) => {
    void getProduct(trigger).catch(() => {});
  };

  const imageUrl = (source, width) => {
    try {
      const url = new URL(source, location.origin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      url.searchParams.set('width', String(width));
      return url.href;
    } catch (error) {
      console.error('Quick view received an invalid product image URL.', error);
      return '';
    }
  };

  const formatPrice = (cents) => {
    const currency = window.Shopify && window.Shopify.currency
      ? window.Shopify.currency.active
      : 'USD';
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(Number(cents) / 100);
  };

  const getOptionGroups = (product) => {
    const options = Array.isArray(product.options) ? product.options : [];
    return options
      .map((option, index) => {
        const name = typeof option === 'string' ? option : option.name;
        const optionIndex = typeof option === 'object' && option.position
          ? Number(option.position) - 1
          : index;
        const values = typeof option === 'object' && Array.isArray(option.values)
          ? option.values
          : [...new Set(product.variants.map((variant) => variant[`option${optionIndex + 1}`]).filter(Boolean))];
        const normalizedName = String(name || '').toLowerCase();
        const kind = normalizedName.includes('color') || normalizedName.includes('colour')
          ? 'color'
          : normalizedName.includes('size')
            ? 'size'
            : 'other';

        if (!values.length || (kind === 'other' && normalizedName === 'title')) return null;

        return {
          index: optionIndex,
          kind,
          name: name || '',
          values,
        };
      })
      .filter(Boolean)
      .sort((left, right) => {
        const rank = { color: 0, size: 1, other: 2 };
        return rank[left.kind] - rank[right.kind];
      });
  };

  const productDescription = (description) => {
    const text = new DOMParser().parseFromString(description || '', 'text/html').body.textContent
      .replace(/\s+/g, ' ')
      .trim();
    return text.length > 420 ? `${text.slice(0, 420)}…` : text;
  };

  const renderProduct = (product, groups, selections, imageIndex) => {
    const variants = product.variants || [];
    const allOptionsSelected = groups.every((group) => Boolean(selections[group.index]));
    const selectedVariant = allOptionsSelected
      ? variants.find((variant) => groups.every(
        (group) => variant[`option${group.index + 1}`] === selections[group.index]
      ))
      : null;
    const previewVariant = selectedVariant || variants.find((variant) => groups.every(
      (group) => !selections[group.index] || variant[`option${group.index + 1}`] === selections[group.index]
    )) || variants[0];
    const availableVariantCount = variants.filter((variant) => variant.available).length;
    const addEnabled = Boolean(selectedVariant && selectedVariant.available);
    const price = (previewVariant && previewVariant.price) || product.price;
    const tier = price / 100 <= 7.5 ? 5 : price / 100 <= 12.5 ? 10 : 15;
    const images = (product.images || []).slice(0, 8);
    if (!images.length && product.featured_image) images.push(product.featured_image);
    const selectedImageIndex = Math.min(imageIndex, Math.max(images.length - 1, 0));
    const imageSrc = images[selectedImageIndex] ? imageUrl(images[selectedImageIndex], 900) : '';
    const productTitle = escapeHtml(product.title);
    const description = escapeHtml(productDescription(product.description));
    const optionMarkup = groups.map((group) => {
      const selectedValue = selections[group.index] || '';
      const label = group.kind === 'color'
        ? copy.color
        : group.kind === 'size'
          ? copy.size
          : group.name;
      const values = group.values.map((value) => {
        const available = variants.some((variant) => (
          variant.available
          && variant[`option${group.index + 1}`] === value
          && groups.every((otherGroup) => (
            otherGroup.index === group.index
            || !selections[otherGroup.index]
            || variant[`option${otherGroup.index + 1}`] === selections[otherGroup.index]
          ))
        ));
        return `
          <button
            type="button"
            data-ginos-qv-option="${group.index}"
            data-ginos-qv-value="${escapeHtml(value)}"
            aria-pressed="${String(value) === selectedValue}"
            ${available ? '' : 'disabled'}
          >${escapeHtml(value)}</button>
        `;
      }).join('');

      return `
        <div class="ginos-quick-view__option">
          <p class="ginos-quick-view__option-label">${escapeHtml(label)}${selectedValue ? `: ${escapeHtml(selectedValue)}` : ''}</p>
          <div class="ginos-quick-view__option-values">${values}</div>
        </div>
      `;
    }).join('');
    const thumbnails = images.map((image, index) => `
      <button
        type="button"
        class="ginos-quick-view__thumbnail"
        data-ginos-qv-image="${index}"
        aria-label="View product image ${index + 1}"
        aria-current="${index === selectedImageIndex}"
      >
        <img src="${escapeHtml(imageUrl(image, 120))}" alt="${productTitle}" loading="lazy">
      </button>
    `).join('');
    const actionLabel = availableVariantCount === 0
      ? copy.soldOut
      : addEnabled
        ? copy.add
        : copy.select;
    const variantId = (selectedVariant || previewVariant || {}).id || '';
    const loadingMarkup = '<span class="ginos-quick-view__spinner" aria-hidden="true"></span>';

    dialog.setAttribute('aria-labelledby', 'ginos-quick-view-title');
    dialog.innerHTML = `
      <div class="ginos-quick-view__gallery">
        ${imageSrc
          ? `<img class="ginos-quick-view__main-image" data-ginos-qv-main src="${escapeHtml(imageSrc)}" alt="${productTitle}">`
          : '<div class="ginos-quick-view__main-image" aria-hidden="true"></div>'}
        <div class="ginos-quick-view__thumbnails">${thumbnails}</div>
      </div>
      <div class="ginos-quick-view__info">
        <button class="ginos-quick-view__close" type="button" data-ginos-qv-close aria-label="${escapeHtml(copy.close)}">×</button>
        <h2 class="ginos-quick-view__title" id="ginos-quick-view-title">${productTitle}</h2>
        <div class="ginos-quick-view__price">
          <strong>${escapeHtml(formatPrice(price))}</strong>
          <span class="ginos-quick-view__tier ginos-quick-view__tier--${tier}">$${tier} SHOP</span>
        </div>
        ${optionMarkup}
        <form data-ginos-qv-form>
          <div class="product-form__error-message-wrapper" role="alert" hidden>
            <span class="product-form__error-message"></span>
          </div>
          <input type="hidden" name="id" value="${escapeHtml(variantId)}">
          <input type="hidden" name="quantity" value="1">
          <button class="ginos-quick-view__add" type="submit" ${addEnabled ? '' : 'disabled'}>
            <span>${escapeHtml(actionLabel)}</span>
            <span class="sold-out-message hidden">${escapeHtml(copy.soldOut)}</span>
            ${loadingMarkup}
          </button>
        </form>
        <p class="ginos-quick-view__shipping">${escapeHtml(copy.shipping)}<br>${escapeHtml(copy.ships)}</p>
        ${description ? `<div class="ginos-quick-view__description">${description}</div>` : ''}
      </div>
    `;
    dialog.removeAttribute('aria-label');
    dialog.querySelector('[data-ginos-qv-close]')?.focus();
  };

  const openQuickView = async (trigger) => {
    const id = ++requestId;
    activeTrigger = trigger;
    trigger.disabled = true;
    trigger.setAttribute('aria-busy', 'true');
    dialog.innerHTML = `
      <div class="ginos-quick-view__loading" role="status" aria-live="polite">
        <span class="ginos-quick-view__loading-spinner" aria-hidden="true"></span>
        <span>${escapeHtml(copy.loading)}</span>
      </div>
    `;
    dialog.setAttribute('aria-label', copy.loading);
    dialog.setAttribute('aria-busy', 'true');
    dialog.showModal();

    try {
      const product = await getProduct(trigger);
      if (id !== requestId || !dialog.open) return;

      const groups = getOptionGroups(product);
      const firstVariant = product.variants.find((variant) => variant.available) || product.variants[0];
      const selections = {};
      groups.forEach((group) => {
        selections[group.index] = group.kind === 'size'
          ? ''
          : firstVariant[`option${group.index + 1}`] || group.values[0] || '';
      });
      dialog._ginosProduct = product;
      dialog._ginosGroups = groups;
      renderProduct(product, groups, selections, 0);
    } catch (error) {
      if (id !== requestId) return;
      console.error(error);
      dialog.innerHTML = `
        <div class="ginos-quick-view__load-error" role="alert">
          <p>${escapeHtml(copy.error)}</p>
          <button type="button" class="ginos-quick-view__close" data-ginos-qv-close aria-label="${escapeHtml(copy.close)}">&times;</button>
        </div>
      `;
      dialog.setAttribute('aria-label', copy.error);
      dialog.querySelector('[data-ginos-qv-close]')?.focus();
    } finally {
      trigger.disabled = false;
      trigger.removeAttribute('aria-busy');
      if (id === requestId) dialog.removeAttribute('aria-busy');
    }
  };

  const closeDialog = () => {
    if (dialog.open) dialog.close();
  };

  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
    }
  });

  dialog.addEventListener('close', () => {
    requestId += 1;
    if (activeTrigger && activeTrigger.isConnected) activeTrigger.focus();
  });

  dialog.addEventListener('click', (event) => {
    const closeButton = event.target.closest('[data-ginos-qv-close]');
    if (closeButton) {
      closeDialog();
      return;
    }

    const thumbnail = event.target.closest('[data-ginos-qv-image]');
    if (thumbnail) {
      const productTitle = dialog.querySelector('.ginos-quick-view__title')?.textContent || '';
      const image = thumbnail.querySelector('img')?.src || '';
      const mainImage = dialog.querySelector('[data-ginos-qv-main]');
      if (mainImage && image) mainImage.src = imageUrl(image, 900);
      dialog.querySelectorAll('[data-ginos-qv-image]').forEach((button) => {
        button.setAttribute('aria-current', String(button === thumbnail));
      });
      if (mainImage) mainImage.alt = productTitle;
      return;
    }

    const optionButton = event.target.closest('[data-ginos-qv-option]');
    if (optionButton && !optionButton.disabled) {
      const selectedOptions = {};
      dialog.querySelectorAll('[data-ginos-qv-option][aria-pressed="true"]').forEach((button) => {
        selectedOptions[button.dataset.ginosQvOption] = button.dataset.ginosQvValue;
      });
      selectedOptions[optionButton.dataset.ginosQvOption] = optionButton.dataset.ginosQvValue;
      const currentImage = dialog.querySelector('[data-ginos-qv-main]')?.src || '';
      const currentIndex = [...dialog.querySelectorAll('[data-ginos-qv-image]')]
        .findIndex((button) => button.getAttribute('aria-current') === 'true');
      renderProduct(
        dialog._ginosProduct,
        dialog._ginosGroups,
        selectedOptions,
        Math.max(currentIndex, 0)
      );
      const mainImage = dialog.querySelector('[data-ginos-qv-main]');
      if (mainImage && currentImage) mainImage.src = currentImage;
      return;
    }

    if (event.target === dialog) closeDialog();
  });

  dialog.addEventListener('submit', async (event) => {
    const form = event.target.closest('[data-ginos-qv-form]');
    if (!form) return;
    event.preventDefault();

    const submitButton = form.querySelector('[type="submit"]');
    if (!submitButton || submitButton.disabled) return;

    const errorWrapper = form.querySelector('.product-form__error-message-wrapper');
    const errorText = form.querySelector('.product-form__error-message');
    submitButton.disabled = true;
    submitButton.classList.add('loading');
    submitButton.querySelector('.ginos-quick-view__spinner')?.classList.add('is-visible');
    errorWrapper.hidden = true;

    try {
      const cart = document.querySelector('cart-drawer') || document.querySelector('cart-notification');
      const formData = new FormData(form);
      if (cart && typeof cart.getSectionsToRender === 'function') {
        const sections = cart.getSectionsToRender().map((section) => section.id);
        if (sections.length) formData.append('sections', sections.join(','));
        formData.append('sections_url', location.pathname);
        if (typeof cart.setActiveElement === 'function') cart.setActiveElement(activeTrigger);
      }

      const cartAddUrl = new URL(ginosQuickViewSection.dataset.cartAddUrl, location.origin);
      if (!cartAddUrl.pathname.endsWith('.js')) {
        cartAddUrl.pathname = `${cartAddUrl.pathname.replace(/\/$/, '')}.js`;
      }
      const response = await fetch(cartAddUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: formData,
      });
      const result = await response.json();

      if (!response.ok || result.status) {
        throw new Error(result.description || result.message || 'The item could not be added to your bag.');
      }

      closeDialog();
      if (cart && typeof cart.renderContents === 'function' && result.sections) {
        cart.renderContents(result);
      } else {
        location.assign('/cart');
      }
    } catch (error) {
      console.error(error);
      errorText.textContent = error.message || copy.error;
      errorWrapper.hidden = false;
      submitButton.disabled = false;
    } finally {
      submitButton.classList.remove('loading');
      submitButton.querySelector('.ginos-quick-view__spinner')?.classList.remove('is-visible');
    }
  });

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-ginos-quick-view]');
    if (!trigger) return;
    event.preventDefault();
    void openQuickView(trigger);
  });

  const prefetchOnIntent = (event) => {
    if (event.type === 'pointerover' && event.pointerType !== 'mouse') return;
    const trigger = event.target.closest('[data-ginos-quick-view]');
    if (trigger && !trigger.disabled) prefetchProduct(trigger);
  };
  document.addEventListener('pointerover', prefetchOnIntent);
  document.addEventListener('focusin', prefetchOnIntent);

}
