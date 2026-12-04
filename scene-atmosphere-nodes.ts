import * as THREE from 'three';
import { LineBasicNodeMaterial, MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, If, abs, attribute, cameraPosition, clamp, cos, dot, exp, float, floor, fract, max, mix, mod, normalize,
  positionGeometry, positionWorld, pow, reference, reflect, sin, smoothstep, step, varying, vec2, vec3, vec4,
} from 'three/tsl';

function skyHash(p: ReturnType<typeof vec2>) {
  const q = fract(p.mul(vec2(123.34, 456.21))).toVar();
  q.addAssign(dot(q, q.add(45.32)));
  return fract(q.x.mul(q.y));
}

const noise = Fn(([p]: [ReturnType<typeof vec2>]) => {
  const i = floor(p);
  const f = fract(p).toVar();
  f.assign(f.mul(f).mul(f.mul(-2).add(3)));
  return mix(
    mix(skyHash(i), skyHash(i.add(vec2(1, 0))), f.x),
    mix(skyHash(i.add(vec2(0, 1))), skyHash(i.add(1)), f.x),
    f.y,
  );
});

const fbm = Fn(([uv]: [ReturnType<typeof vec2>]) => {
  const p = uv.toVar();
  const amount = float(0).toVar();
  for (let i = 0; i < 4; i++) {
    amount.addAssign(noise(p).mul(.5 ** (i + 1)));
    p.assign(vec2(p.x.mul(.8).sub(p.y.mul(.6)), p.x.mul(.6).add(p.y.mul(.8))).mul(2.05));
  }
  return amount;
});

export function skyNode(legacy: THREE.ShaderMaterial) {
  const u = legacy.uniforms;
  const horizon = reference('value', 'color', u.horizon);
  const zenith = reference('value', 'color', u.zenith);
  const sunDir = reference('value', 'vec3', u.sunDir);
  const sunColor = reference('value', 'color', u.sunColor);
  const sunlight = reference('value', 'float', u.sunlight);
  const twilight = reference('value', 'float', u.twilight);
  const time = reference('value', 'float', u.uTime);
  const storm = reference('value', 'float', u.storm);
  const flash = reference('value', 'float', u.flash);
  const material = new MeshBasicNodeMaterial({ side: legacy.side, depthWrite: false, toneMapped: false, fog: false });
  const direction = varying(normalize(positionGeometry));
  material.fragmentNode = Fn(() => {
    const ray = normalize(direction).toVar();
    const h = max(0, ray.y).toVar();
    const color = mix(horizon, zenith, pow(smoothstep(0, .82, h), .72)).toVar();
    const sunDot = max(dot(ray, normalize(sunDir)), 0).toVar();
    const horizonBand = exp(h.mul(-7.5));
    const scatter = mix(sunColor, vec3(1, .55, .28), twilight);
    color.addAssign(scatter.mul(pow(sunDot, 5)).mul(twilight.mul(.34).add(.18))
      .mul(horizonBand.mul(.65).add(.35)).mul(sunlight.mul(.85).add(.15)));
    const sunMask = smoothstep(0, .08, sunDir.y.add(.05));
    const disc = smoothstep(.9992, .99975, sunDot).mul(2.4);
    const stormFade = storm.mul(-.97).add(1);
    color.addAssign(sunColor.mul(pow(sunDot, 80).mul(.85).add(disc)).mul(sunMask).mul(stormFade));

    const night = smoothstep(0, .32, sunlight).oneMinus().mul(stormFade);
    If(night.greaterThan(.01).and(ray.y.greaterThan(.02)), () => {
      const moonDir = normalize(vec3(sunDir.x.negate(), max(.28, sunDir.y.negate()), sunDir.z.negate()));
      const moonDot = max(dot(ray, moonDir), 0);
      color.addAssign(vec3(.75, .84, .98).mul(pow(moonDot, 120).mul(.45)
        .add(smoothstep(.9992, .9996, moonDot).mul(1.1))).mul(night));
      const starRand = skyHash(floor(ray.xz.div(ray.y.add(.18)).mul(140)));
      const twinkle = sin(time.mul(2.4).add(starRand.mul(40))).mul(.35).add(.65);
      const star = step(.994, starRand).mul(smoothstep(.08, .35, h)).mul(twinkle).mul(night);
      color.addAssign(vec3(.85, .91, 1).mul(star).mul(.85));
    });

    If(ray.y.greaterThan(.015), () => {
      const uv = ray.xz.div(ray.y.add(.14)).mul(1.15).add(vec2(time.mul(.006), time.mul(-.003)));
      const n1 = fbm(uv).toVar();
      const n2 = fbm(uv.mul(2.1).add(vec2(4.2, -1.7))).toVar();
      const density = smoothstep(storm.mul(-.24).add(.46), storm.mul(-.18).add(.78), n1.mul(.72).add(n2.mul(.28)));
      const fade = smoothstep(.015, .16, ray.y).mul(smoothstep(.58, .96, ray.y).oneMinus());
      const silver = pow(sunDot, 6).mul(.45).add(.55);
      const cloudLit = mix(vec3(.98, .98, .99), vec3(1, .74, .54), twilight.mul(.85));
      const cloudDark = mix(vec3(.62, .72, .82), vec3(.44, .36, .48), twilight.mul(.85));
      const cloud = mix(cloudDark, cloudLit, clamp(n2.mul(.6).add(silver.mul(.5)), 0, 1));
      const lit = mix(vec3(.08, .12, .20), cloud, max(sunlight, twilight.mul(.65)));
      color.assign(mix(color, mix(lit, horizon.mul(n2.mul(.55).add(.34)), storm),
        density.mul(fade).mul(mix(.68, .96, storm))));
    });
    color.addAssign(vec3(.65, .78, 1).mul(flash).mul(h.mul(.65).add(.42)));
    return vec4(color, 1);
  })();
  return material;
}

export function environmentNode() {
  const material = new MeshBasicNodeMaterial({ side: THREE.BackSide, toneMapped: false, fog: false });
  const d = normalize(varying(normalize(positionGeometry)));
  const horizon = vec3(.76, .88, .96);
  const sky = mix(horizon, vec3(.24, .56, .86), pow(max(d.y, 0), .58));
  const ground = mix(horizon.mul(.78), vec3(.46, .42, .36), pow(max(d.y.negate(), 0), .45));
  const sun = max(dot(d, normalize(vec3(.48, .62, .56))), 0);
  material.fragmentNode = vec4(d.y.greaterThanEqual(0).select(sky, ground)
    .add(vec3(1, .94, .82).mul(pow(sun, 42).mul(1.4).add(pow(sun, 6).mul(.25)))), 1);
  return material;
}

const waveHeight = Fn(([p, time]: [ReturnType<typeof vec2>, ReturnType<typeof float>]) =>
  sin(p.x.mul(.24).add(p.y.mul(.14)).add(time.mul(1.15))).mul(.35)
    .add(sin(p.x.mul(.52).sub(p.y.mul(.39)).add(time.mul(1.55))).mul(.22))
    .add(sin(p.x.mul(1.18).add(p.y.mul(.87)).sub(time.mul(2.10))).mul(.11))
    .add(sin(p.x.mul(2.35).sub(p.y.mul(1.92)).add(time.mul(2.65))).mul(.055)));

export function oceanNode(legacy: THREE.ShaderMaterial) {
  const u = legacy.uniforms;
  const time = reference('value', 'float', u.uTime);
  const light = reference('value', 'float', u.uLight);
  const sunDir = reference('value', 'vec3', u.uSunDir);
  const sunColor = reference('value', 'color', u.uSunColor);
  const horizon = reference('value', 'color', u.uHorizon);
  const zenith = reference('value', 'color', u.uZenith);
  const fogColor = reference('value', 'color', u.uFogColor);
  const fogRange = reference('value', 'vec2', u.uFogRange);
  const material = new MeshBasicNodeMaterial({ fog: false });
  material.fragmentNode = Fn(() => {
    const p = positionWorld.xz.toVar();
    const view = cameraPosition.sub(positionWorld).toVar();
    const distance = view.length().toVar();
    const V = view.div(max(distance, .001)).toVar();
    const detail = smoothstep(140, 520, distance).oneMinus();
    const h = waveHeight(p, time).toVar();
    const normal = normalize(vec3(h.sub(waveHeight(p.add(vec2(.35, 0)), time)).mul(.32).mul(detail), 1,
      h.sub(waveHeight(p.add(vec2(0, .35)), time)).mul(.32).mul(detail))).toVar();
    const surf = p.x.sub(459).add(sin(p.y.mul(.075)).mul(.8))
      .add(sin(p.y.mul(.21).add(time.mul(.4))).mul(.35)).toVar();
    const shallow = smoothstep(2, 68, surf).oneMinus();
    const water = mix(vec3(.015, .14, .26), vec3(.05, .44, .46), shallow).mul(light.mul(.8).add(.2));
    const cosTheta = clamp(dot(normal, V), 0, 1);
    const fresnel = pow(cosTheta.oneMinus(), 4.2).mul(.965).add(.035);
    const refl = reflect(V.negate(), normal);
    const sky = mix(horizon, zenith, pow(clamp(refl.y, 0, 1), .65));
    const H = normalize(normalize(sunDir).add(V));
    const nh = max(dot(normal, H), 0);
    const spec = pow(nh, 210).mul(1.9).add(pow(nh, 28).mul(.18)).mul(smoothstep(.22, .45, light));
    const color = mix(water, sky, fresnel.mul(.86)).add(sunColor.mul(spec));
    const surfZone = smoothstep(1.5, 22, surf).oneMinus();
    const warp = sin(p.y.mul(.14).add(time.mul(.25))).mul(1.4)
      .add(cos(p.y.mul(.37).sub(time.mul(.35))).mul(.6));
    const surf1 = sin(surf.add(warp).mul(.85).sub(time.mul(1.45)));
    const surf2 = sin(surf.sub(warp.mul(.5)).mul(1.9).sub(time.mul(1.95)));
    const breakup = sin(p.y.mul(.62).add(surf.mul(.4)).add(time.mul(.4))).mul(.45).add(.55);
    const foam = smoothstep(.68, .97, surf1.mul(.7).add(surf2.mul(.3))).mul(surfZone)
      .mul(breakup).mul(smoothstep(-1.2, 2.5, surf));
    const wash = smoothstep(0, 3.4, surf).oneMinus().mul(smoothstep(-1.4, .7, surf));
    const foamColor = mix(vec3(.28, .34, .42), vec3(.95, .97, .98), light);
    const surface = mix(color, foamColor, clamp(foam.mul(.52).add(wash.mul(.75)), 0, .82));
    return vec4(mix(surface, fogColor, smoothstep(fogRange.x, fogRange.y, distance)), 1);
  })();
  return material;
}

export function rainNode(legacy: THREE.ShaderMaterial) {
  const u = legacy.uniforms;
  const time = reference('value', 'float', u.seconds);
  const amount = reference('value', 'float', u.amount);
  const focus = reference('value', 'vec3', u.focus);
  const tail = float(attribute('tail', 'float'));
  const speed = mix(17, 27, positionGeometry.z);
  const y = mod(positionGeometry.y.mul(14).sub(time.mul(speed)), 14).sub(3).add(max(0, focus.y.sub(7)));
  const cell = mod(positionGeometry.xz.mul(24).add(vec2(y.mul(.24).add(time.mul(.86)), y.mul(.11)))
    .sub(focus.xz), 24).sub(12);
  const point = vec3(cell.x.add(focus.x).add(tail.mul(.14)), y.add(tail.mul(mix(.38, .7, positionGeometry.x))),
    cell.y.add(focus.z).add(tail.mul(.065)));
  const fade = smoothstep(8, 11.8, max(abs(cell.x), abs(cell.y))).oneMinus()
    .mul(smoothstep(.1, .8, y)).mul(smoothstep(.65, 2, point.distance(cameraPosition)))
    .mul(mix(.22, 1, tail.oneMinus()));
  const material = new LineBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false });
  material.positionNode = point;
  material.fragmentNode = vec4(.60, .71, .82, varying(fade).mul(amount).mul(.42));
  return material;
}
