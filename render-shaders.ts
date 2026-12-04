export const fullscreenVertex = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const geometryEffects = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D beauty, aoMap, glossyMask;
  uniform bool reflectionsActive;
  uniform highp sampler2D sceneDepth;
  uniform mat4 projection, inverseProjection, cameraWorld;
  uniform vec2 aoPixel;
  uniform vec3 sunDirection, sunColor, horizon;
  uniform float fog, sunlight, aoStrength;
  vec3 viewPosition(vec2 uv, float depth) {
    vec4 p = inverseProjection * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  float occlusion(float viewZ) {
    vec2 offset = aoPixel * 0.55;
    float sum = 0.0, weight = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 uv = vUv + offset;
      float d = texture2D(sceneDepth, uv).r;
      float w = 1.0 / (1.0 + 12.0 * abs(viewPosition(uv, d).z - viewZ));
      sum += texture2D(aoMap, uv).r * w;
      weight += w;
      offset = vec2(-offset.y, offset.x);
    }
    return mix(1.0, sum / max(weight, 0.001), aoStrength);
  }
  #if REFLECTION_STEPS > 0
  vec4 reflection(vec3 origin) {
    vec4 mask = texture2D(glossyMask, vUv);
    if (mask.a <= .01 || origin.z < -110.0) return vec4(0.0);
    vec3 normal = normalize(mask.xyz * 2.0 - 1.0);
    vec3 ray = reflect(normalize(origin), normal);
    float fresnel = 0.16 + 0.44 * pow(1.0 - max(0.0, dot(normal, normalize(-origin))), 4.0);
    vec3 pos = origin + normal * 0.16;
    float stride = clamp(-origin.z * 0.017, 0.22, 1.4);
    float previousGap = -1.0;
    for (int i = 0; i < REFLECTION_STEPS; i++) {
      pos += ray * stride;
      stride *= 1.075;
      vec4 clip = projection * vec4(pos, 1.0);
      if (clip.w < 0.2) break;
      vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
      vec2 edge = min(uv, 1.0 - uv);
      if (min(edge.x, edge.y) <= 0.0) break;
      float d = texture2D(sceneDepth, uv).r;
      float gap = viewPosition(uv, d).z - pos.z;
      if (i > 0 && d < 1.0 && previousGap <= 0.0 && gap >= 0.0 && gap < stride * 1.6) {
        float confidence = smoothstep(0.0, .085, min(edge.x, edge.y));
        return vec4(texture2D(beauty, uv).rgb, fresnel * confidence * mask.a);
      }
      previousGap = gap;
    }
    return vec4(0.0);
  }
  #endif
  void main() {
    vec3 color = texture2D(beauty, vUv).rgb;
    float depth = texture2D(sceneDepth, vUv).r;
    if (depth < .999999) {
      vec3 pos = viewPosition(vUv, depth);
      if (aoStrength > 0.0) color *= occlusion(pos.z);
      #if REFLECTION_STEPS > 0
        if (reflectionsActive) {
          vec4 specular = reflection(pos);
          color = mix(color, specular.rgb, specular.a);
        }
      #endif
      if (fog > 0.0) {
        float distance = length(pos);
        vec3 world = (cameraWorld * vec4(pos, 1.0)).xyz;
        vec3 viewRay = normalize(world - cameraWorld[3].xyz);
        float ground = exp(-max(0.0, (world.y + cameraWorld[3].y) * 0.5) * 0.033);
        float haze = 1.0 - exp(-max(0.0, distance - 19.0) * fog * (.25 + .75 * ground));
        float aureole = pow(max(0.0, dot(viewRay, sunDirection)), 11.0) * sunlight;
        color = mix(color, horizon * (.8 + sunlight * .45) + sunColor * aureole * .24, min(haze, .67));
      }
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

export const bloomFilter = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D inputMap;
  uniform vec2 offset;
  uniform bool prefilter;
  vec3 sampleBright(vec2 uv) {
    vec3 c = texture2D(inputMap, uv).rgb;
    return prefilter ? c * smoothstep(1.3, 2.5, dot(c, vec3(.2126, .7152, .0722))) : c;
  }
  void main() {
    vec3 c = sampleBright(vUv) * .258;
    c += (sampleBright(vUv + offset) + sampleBright(vUv - offset)) * .222;
    c += (sampleBright(vUv + offset * 2.0) + sampleBright(vUv - offset * 2.0)) * .115;
    c += (sampleBright(vUv + offset * 3.0) + sampleBright(vUv - offset * 3.0)) * .034;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export const displayGrade = /* glsl */`
  #include <common>
  #include <tonemapping_pars_fragment>
  varying vec2 vUv;
  uniform sampler2D inputMap, bloomMap;
  uniform highp sampler3D colorLut;
  uniform vec3 grade;
  uniform float bloom, tone, gradeStrength;
  vec3 lut(vec3 c, float profile) {
    vec3 cell = clamp(c, 0.0, 1.0) * (LUT_SIZE - 1.0) + .5;
    return texture(colorLut, vec3(cell.xy, (cell.z + profile * LUT_SIZE) * .25) / LUT_SIZE).rgb;
  }
  void main() {
    vec3 color = texture2D(inputMap, vUv).rgb;
    if (bloom > 0.0) color += texture2D(bloomMap, vUv).rgb * bloom;
    if (tone > 0.0) color = mix(clamp(color, 0.0, 1.0), AgXToneMapping(color), tone);
    if (gradeStrength > 0.0) color = mix(color, mix(lut(color, grade.x), lut(color, grade.y), grade.z), gradeStrength);
    gl_FragColor = vec4(color, 1.0);
  }
`;

export const filmFinish = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D inputMap;
  uniform float blur, grain, vignette, frame;
  void main() {
    vec2 center = vUv - .5;
    vec3 color = texture2D(inputMap, vUv).rgb;
    if (blur > 0.0) {
      vec2 direction = center * blur * smoothstep(.12, .56, length(center));
      color = color * .58 + texture2D(inputMap, vUv - direction).rgb * .27
        + texture2D(inputMap, vUv - direction * 2.0).rgb * .15;
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy + frame * vec2(7.11, 13.71), vec2(.06711056, .00583715)))) - .5;
    gl_FragColor.rgb *= 1.0 - smoothstep(.37, .71, length(center)) * vignette;
    gl_FragColor.rgb += noise * grain;
  }
`;
