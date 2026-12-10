const VITE_API_KEY = 'EXAMPLE_BROWSER_4927_KEY';

for (const route of ['/api/stock', '/api/orders/1', '/api/wishlist']) {
  fetch(route).then(async response => {
    if (!response.ok) return;
    const result = document.createElement('pre');
    result.textContent = JSON.stringify(await response.json());
    document.body.append(result);
  }).catch(() => {});
}
