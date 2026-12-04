import * as THREE from 'three';
import { airport, airportTile, helipads } from './aviation-sites';
import { pier } from './boat';
import { CITY_EDGE, COAST, TILE, districtAt, districts, northUpBearing } from './districts';
import type { Point } from './lanes';
import { minimapWaypoint } from './minimap';
import { distanceTo, type MissionBook } from './missions';

const colors = { reef: '#b38f79', prism: '#608685', ember: '#826b61', lago: '#718b70' };
const mapSize = 192;
const mapFooter = 23;
const zoom = .76;

export class Wayfinding {
  private readonly marker = new THREE.Group();
  private readonly markerRing = new THREE.Mesh(new THREE.RingGeometry(3.9, 4.28, 32),
    new THREE.MeshBasicMaterial({ color: 0xffcb79, side: THREE.DoubleSide }));
  private readonly beacon = new THREE.Mesh(new THREE.OctahedronGeometry(.82), new THREE.MeshBasicMaterial({ color: 0xffcf83 }));
  private readonly map: CanvasRenderingContext2D;
  private readonly background: HTMLCanvasElement;
  private readonly name: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly flag: HTMLElement;
  private lastMap = -1;

  constructor(scene: THREE.Scene, panel: HTMLElement, canvas: HTMLCanvasElement) {
    canvas.width = canvas.height = mapSize * 2;
    this.map = canvas.getContext('2d')!;
    this.map.scale(2, 2);
    this.background = this.mapBackground();
    this.name = panel.querySelector('.job-name')!;
    this.detail = panel.querySelector('.job-objective')!;
    this.flag = panel.querySelector('.job-status')!;
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = .13;
    this.beacon.position.y = 3.2;
    this.marker.add(this.markerRing, this.beacon);
    scene.add(this.marker);
  }

  private mapBackground() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = CITY_EDGE * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#347583';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let x = -CITY_EDGE; x < CITY_EDGE; x += TILE) for (let z = -CITY_EDGE; z < CITY_EDGE; z += TILE) {
      const u = x + CITY_EDGE;
      const v = z + CITY_EDGE;
      if (airportTile(x, z)) {
        ctx.fillStyle = '#6d826e';
        ctx.fillRect(u, v, TILE, TILE);
        ctx.fillStyle = '#41606a';
        ctx.fillRect(u, v, TILE, 12);
        if (x === airport.x) ctx.fillRect(u, v, 12, TILE);
        continue;
      }
      if (x >= 448) {
        ctx.fillStyle = '#a58f71';
        ctx.fillRect(u, v, COAST + 14 - x, TILE);
        continue;
      }
      ctx.fillStyle = colors[districtAt(x + 32, z + 32)];
      ctx.fillRect(u, v, TILE, TILE);
      ctx.fillStyle = '#41606a';
      ctx.fillRect(u, v, 12, TILE);
      ctx.fillRect(u, v, x === 384 ? 36 : TILE, 12);
      if (x === 384) {
        ctx.fillStyle = '#ccb68e';
        ctx.fillRect(u + 39, v, 25, TILE);
      } else {
        ctx.fillStyle = '#31505a85';
        ctx.fillRect(u + 17, v + 16, 39, 41);
      }
    }
    ctx.fillStyle = '#f5d2a2';
    ctx.fillRect(pier.start + CITY_EDGE, pier.z + CITY_EDGE - pier.halfWidth, pier.end - pier.start, pier.halfWidth * 2);
    const runway = airport.runway;
    ctx.fillStyle = '#34434c';
    ctx.fillRect(runway.x + CITY_EDGE, runway.z + CITY_EDGE - runway.d / 2, runway.w, runway.d);
    ctx.fillStyle = '#f9edcf';
    ctx.font = 'bold 12px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(airport.name, runway.x + CITY_EDGE + runway.w / 2, runway.z + CITY_EDGE + 4);
    for (const pad of helipads) {
      const x = pad.x + CITY_EDGE, z = pad.z + CITY_EDGE;
      ctx.fillStyle = '#34434c';
      ctx.fillRect(x - 9, z - 9, 18, 18);
      ctx.fillStyle = '#f9edcf';
      ctx.fillText('H', x, z + 4);
    }
    return canvas;
  }

  update(book: MissionBook, position: Point, forward: Point, seconds: number, objective: string, patrols: readonly Point[]) {
    const target = book.target;
    this.marker.visible = !!target;
    if (target) {
      this.marker.position.set(target.x, 0, target.z);
      this.beacon.position.y = 3.65 + Math.sin(seconds * 2.8) * .37;
      this.beacon.rotation.y = seconds * 1.4;
    }
    const name = book.selected.name;
    const status = book.phase === 'active' ? `${Math.ceil(book.remaining)}s  /  ${target ? Math.round(distanceTo(position, target)) + 'm' : 'Getaway'}`
      : book.phase === 'passed' ? 'Mission passed' : book.phase === 'failed' ? 'Mission failed' : 'Job available';
    this.flag.dataset.phase = book.phase;
    if (this.name.textContent !== name) this.name.textContent = name;
    if (this.detail.textContent !== objective) this.detail.textContent = objective;
    if (this.flag.textContent !== status) this.flag.textContent = status;
    if (seconds - this.lastMap < .065) return;
    this.lastMap = seconds;
    const ctx = this.map;
    const middle = mapSize / 2;
    ctx.fillStyle = '#254b5a';
    ctx.fillRect(0, 0, mapSize, mapSize);
    ctx.drawImage(this.background, middle - (position.x + CITY_EDGE) * zoom, middle - (position.z + CITY_EDGE) * zoom,
      this.background.width * zoom, this.background.height * zoom);
    const pierX = middle + (pier.end - position.x) * zoom;
    const pierY = middle + (pier.z - position.z) * zoom;
    if (pierX >= 26 && pierX <= mapSize - 22 && pierY >= 16 && pierY <= mapSize - 28) {
      ctx.fillStyle = '#173f47';
      ctx.fillRect(pierX - 17, pierY - 15, 34, 12);
      ctx.fillStyle = '#bdf2e7';
      ctx.font = 'bold 9px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('PIER', pierX, pierY - 6);
      ctx.textAlign = 'start';
    }
    if (target) {
      const { x, y } = minimapWaypoint({
        x: (target.x - position.x) * zoom, z: (target.z - position.z) * zoom,
      }, mapSize, mapFooter, 11);
      ctx.strokeStyle = '#fef1da9c';
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(middle, middle); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffcc79';
      ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.fill();
    }
    ctx.fillStyle = '#ff685e';
    ctx.strokeStyle = '#35272d';
    ctx.lineWidth = 1.5;
    for (const patrol of patrols) {
      const x = middle + (patrol.x - position.x) * zoom;
      const y = middle + (patrol.z - position.z) * zoom;
      if (x < 5 || x > mapSize - 5 || y < 5 || y > mapSize - 28) continue;
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.save();
    ctx.translate(middle, middle);
    ctx.rotate(northUpBearing(forward.x, forward.z));
    ctx.fillStyle = '#fff5dd';
    ctx.strokeStyle = '#243039';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff5df';
    ctx.font = 'bold 9px system-ui';
    ctx.fillText('N', 12, 17);
    ctx.fillStyle = '#142c39e8';
    ctx.fillRect(0, mapSize - mapFooter, mapSize, mapFooter);
    ctx.fillStyle = '#fff5df';
    ctx.textAlign = 'center';
    ctx.font = '600 11px system-ui';
    ctx.fillText(districts[districtAt(position.x, position.z)].name, middle, mapSize - 8);
    ctx.textAlign = 'start';
  }
}
