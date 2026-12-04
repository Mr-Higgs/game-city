export function rendererChoice(search: string, defaultRenderer: 'webgl' | 'webgpu' = 'webgl') {
  const requested = new URLSearchParams(search).get('renderer');
  return requested === 'webgl' || requested === 'webgpu' ? requested : defaultRenderer;
}
