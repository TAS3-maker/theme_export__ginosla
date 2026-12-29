class CartDrawer extends HTMLElement {
  constructor() {
    super();

    this.addEventListener('keyup', (evt) => evt.code === 'Escape' && this.close());
    this.querySelector('#CartDrawer-Overlay').addEventListener('click', this.close.bind(this));
    this.setHeaderCartIconAccessibility();
  }

  setHeaderCartIconAccessibility() {
    const cartLink = document.querySelector('#cart-icon-bubble');
    if (!cartLink) return;

    cartLink.setAttribute('role', 'button');
    cartLink.setAttribute('aria-haspopup', 'dialog');
    cartLink.addEventListener('click', (event) => {
      event.preventDefault();
      this.open(cartLink);
    });
    cartLink.addEventListener('keydown', (event) => {
      if (event.code.toUpperCase() === 'SPACE') {
        event.preventDefault();
        this.open(cartLink);
      }
    });
  }

  open(triggeredBy) {
    if (this.classList.contains('active')) return;
    if (triggeredBy) this.setActiveElement(triggeredBy);
    const cartDrawerNote = this.querySelector('[id^="Details-"] summary');
    if (cartDrawerNote && !cartDrawerNote.hasAttribute('role')) this.setSummaryAccessibility(cartDrawerNote);
    // here the animation doesn't seem to always get triggered. A timeout seem to help
    setTimeout(() => {
      this.classList.add('animate', 'active');
    });

    this.addEventListener(
      'transitionend',
      () => {
        const containerToTrapFocusOn = this.classList.contains('is-empty')
          ? this.querySelector('.drawer__inner-empty')
          : document.getElementById('CartDrawer');
        const focusElement = this.querySelector('.drawer__inner') || this.querySelector('.drawer__close');
        trapFocus(containerToTrapFocusOn, focusElement);
      },
      { once: true },
    );

    document.body.classList.add('overflow-hidden');

    // cart-drawer-items is a CartItems subclass that extends createViewEventElement.
    // Its `view-event-trigger="manual"` skips auto-dispatch on connect; we fire
    // it here when the drawer opens, with `context: 'dialog'` from the payload attribute.
    this.querySelector('cart-drawer-items')?.dispatchViewEvent();
  }

  close() {
    this.classList.remove('active');
    removeTrapFocus(this.activeElement);
    document.body.classList.remove('overflow-hidden');
  }

  setSummaryAccessibility(cartDrawerNote) {
    cartDrawerNote.setAttribute('role', 'button');
    cartDrawerNote.setAttribute('aria-expanded', 'false');

    if (cartDrawerNote.nextElementSibling.getAttribute('id')) {
      cartDrawerNote.setAttribute('aria-controls', cartDrawerNote.nextElementSibling.id);
    }

    cartDrawerNote.addEventListener('click', (event) => {
      event.currentTarget.setAttribute('aria-expanded', !event.currentTarget.closest('details').hasAttribute('open'));
    });

    cartDrawerNote.parentElement.addEventListener('keyup', onKeyUpEscape);
  }

  renderContents(parsedState) {
    this.classList.remove('is-empty');
    this.querySelector('.drawer__inner').classList.contains('is-empty') &&
      this.querySelector('.drawer__inner').classList.remove('is-empty');
    this.productId = parsedState.id;
    this.getSectionsToRender().forEach((section) => {
      const sectionElement = section.selector
        ? document.querySelector(section.selector)
        : document.getElementById(section.id);

      if (!sectionElement) return;
      sectionElement.innerHTML = this.getSectionInnerHTML(parsedState.sections[section.id], section.selector);
    });

    setTimeout(() => {
      this.querySelector('#CartDrawer-Overlay').addEventListener('click', this.close.bind(this));
      this.open();
    });
  }

  getSectionInnerHTML(html, selector = '.shopify-section') {
    return new DOMParser().parseFromString(html, 'text/html').querySelector(selector).innerHTML;
  }

  getSectionsToRender() {
    return [
      {
        id: 'cart-drawer',
        selector: '#CartDrawer',
      },
      {
        id: 'cart-icon-bubble',
      },
    ];
  }

  getSectionDOM(html, selector = '.shopify-section') {
    return new DOMParser().parseFromString(html, 'text/html').querySelector(selector);
  }

  setActiveElement(element) {
    this.activeElement = element;
  }
}

customElements.define('cart-drawer', CartDrawer);

class CartDrawerItems extends CartItems {
  getSectionsToRender() {
    return [
      {
        id: 'CartDrawer',
        section: 'cart-drawer',
        selector: '.drawer__inner',
      },
      {
        id: 'cart-icon-bubble',
        section: 'cart-icon-bubble',
        selector: '.shopify-section',
      },
    ];
  }
}

customElements.define('cart-drawer-items', CartDrawerItems);

class CartDrawerUpsell extends HTMLElement {
  constructor() {
    super();
    this.onClick = this.onClick.bind(this);
  }

  connectedCallback() {
    const template = this.querySelector('template[data-cart-upsell-candidates]');
    const productList = this.querySelector('[data-cart-upsell-list]');
    if (!template || !productList) return;

    const remainingCents = Number(this.dataset.remainingCents);
    const candidates = [...template.content.querySelectorAll('[data-cart-upsell-candidate]')];
    candidates.sort((first, second) => {
      const firstPrice = Number(first.dataset.priceCents);
      const secondPrice = Number(second.dataset.priceCents);
      return (
        Math.abs(firstPrice - remainingCents) - Math.abs(secondPrice - remainingCents) ||
        firstPrice - secondPrice
      );
    });

    productList.replaceChildren(...candidates.slice(0, 4).map((candidate) => candidate.cloneNode(true)));
    if (!candidates.length) this.hidden = true;
    this.addEventListener('click', this.onClick);
  }

  disconnectedCallback() {
    this.removeEventListener('click', this.onClick);
  }

  onClick(event) {
    const button = event.target instanceof Element ? event.target.closest('[data-cart-upsell-add]') : null;
    if (!button || !this.contains(button)) return;

    event.preventDefault();
    void this.addProduct(button);
  }

  async addProduct(button) {
    const drawer = this.closest('cart-drawer');
    const variantId = button.dataset.variantId;
    if (!drawer || !variantId) {
      const error = new Error('Cart drawer upsell is missing a drawer or available variant.');
      console.error(error);
      this.showError();
      return;
    }

    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = button.dataset.loadingLabel || 'Adding...';

    const formData = new FormData();
    formData.append('id', variantId);
    formData.append('quantity', '1');
    formData.append('sections', drawer.getSectionsToRender().map((section) => section.id).join(','));
    formData.append('sections_url', window.location.pathname);

    let addSucceeded = false;

    try {
      const cartAddUrl = new URL(routes.cart_add_url, window.location.origin);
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
      let state;
      try {
        state = await response.json();
      } catch {
        throw new Error('The store returned an invalid cart response. Please try again.');
      }

      if (!response.ok || state.status) {
        throw new Error(state.description || state.message || `Cart add failed with status ${response.status}.`);
      }

      const sectionIds = drawer.getSectionsToRender().map((section) => section.id);
      addSucceeded = true;
      let sections = state.sections;
      if (!this.hasRequiredSections(sections, sectionIds)) {
        sections = await this.fetchCartSections(sectionIds);
      }

      const cartDataPromise =
        typeof CartItems !== 'undefined' ? CartItems.fetchCartData() : Promise.resolve(null);
      try {
        drawer.renderContents({ ...state, sections });
      } catch (renderError) {
        console.error('Cart was updated, but its returned sections could not refresh the drawer.', renderError);
        const freshSections = await this.fetchCartSections(sectionIds);
        drawer.renderContents({ ...state, sections: freshSections });
      }

      const cartData = await cartDataPromise;
      if (!cartData) {
        console.error(new Error('Cart was updated, but refreshed cart data was unavailable.'));
        return;
      }

      try {
        await publish(PUB_SUB_EVENTS.cartUpdate, {
          source: 'cart-drawer-upsell',
          productVariantId: variantId,
          cartData,
        });
      } catch (error) {
        console.error('Cart drawer upsell was added, but cart update subscribers failed.', error);
      }
    } catch (error) {
      console.error(error);
      this.showError(
        addSucceeded
          ? 'Item added, but the cart could not refresh. Please close and reopen the cart.'
          : error instanceof Error && error.message !== 'Failed to fetch'
            ? error.message
            : undefined,
      );
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        button.textContent = button.dataset.buttonLabel || 'Add';
      }
    }
  }

  hasRequiredSections(sections, sectionIds) {
    return Boolean(
      sections && sectionIds.every((sectionId) => typeof sections[sectionId] === 'string' && sections[sectionId]),
    );
  }

  async fetchCartSections(sectionIds) {
    const url = new URL(routes.cart_url, window.location.origin);
    url.searchParams.set('sections', sectionIds.join(','));
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    const sections = await response.json();

    if (!response.ok || !this.hasRequiredSections(sections, sectionIds)) {
      throw new Error(`Cart refresh did not return all required sections (status ${response.status}).`);
    }

    return sections;
  }

  showError(message) {
    const error = this.querySelector('[data-cart-upsell-error]');
    if (!error) return;
    error.textContent =
      message || this.dataset.errorMessage || 'This item could not be added. Please try again.';
    error.hidden = false;
  }
}

customElements.define('cart-drawer-upsell', CartDrawerUpsell);
