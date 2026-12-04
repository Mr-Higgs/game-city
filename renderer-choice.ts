export function rendererChoice(search: string, defaultRenderer: 'webgl' | 'webgpu' = 'webgl') {
  const requested = new URLSearchParams(search).get('renderer');
  return requested === 'webgl' || requested === 'webgpu' ? requested : defaultRenderer;
}

export function canRenderHalfFloat(gl: WebGL2RenderingContext) {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return false;
  const framebuffer = gl.createFramebuffer();
  const color = gl.createRenderbuffer();
  const previousFramebuffer = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
  const previousRenderbuffer = gl.getParameter(gl.RENDERBUFFER_BINDING);
  try {
    if (!framebuffer || !color) return false;
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA16F, 1, 1);
    gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    return gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } finally {
    gl.bindRenderbuffer(gl.RENDERBUFFER, previousRenderbuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, previousFramebuffer);
    gl.deleteRenderbuffer(color);
    gl.deleteFramebuffer(framebuffer);
  }
}
