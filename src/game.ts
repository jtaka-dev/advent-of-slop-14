// Low-poly 3D ring track, car physics, chase camera. All rendering with three.js.
import * as THREE from 'three';
import type { Command } from './voice';

const TRACK_R = 60; // centerline radius
const TRACK_W = 16; // road width
const R_IN = TRACK_R - TRACK_W / 2;
const R_OUT = TRACK_R + TRACK_W / 2;
const TAU = Math.PI * 2;

export type Hud = {
  speed: number;
  lap: number;
  lapTime: number;
  best: number | null;
  offTrack: boolean;
  boost: boolean;
};

export class Game {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private car = new THREE.Group();
  private wheels: THREE.Mesh[] = [];
  private renderer: THREE.WebGLRenderer;

  // physics state
  private pos = new THREE.Vector2(0, TRACK_R); // start on the +Z side of the ring
  private heading = 0; // radians, direction of travel in the xz plane
  private speed = 0;
  private steer = 0; // -1..1, set by voice, decays
  private throttle = 0;
  private brakeUntil = 0;
  private boostUntil = 0;
  private now = 0;

  // laps
  private angle = Math.PI / 2;
  private progress = 0;
  private lap = 0;
  private lapStart = 0;
  best: number | null = Number(localStorage.getItem('voice-racer-best')) || null;
  lastLapMsg: string | null = null;

  private paused = true;
  private onHud: (h: Hud) => void;

  constructor(canvas: HTMLCanvasElement, onHud: (h: Hud) => void) {
    this.onHud = onHud;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 600);
    this.scene.background = new THREE.Color(0x87c5eb);
    this.scene.fog = new THREE.Fog(0x87c5eb, 120, 320);

    const sun = new THREE.DirectionalLight(0xfff2d9, 2.2);
    sun.position.set(60, 90, 30);
    this.scene.add(sun, new THREE.AmbientLight(0xbfd9ff, 0.9));

    this.buildWorld();
    this.buildCar();
    this.reset();

    addEventListener('resize', () => this.resize());
    this.resize();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  private buildWorld() {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(340, 48),
      new THREE.MeshLambertMaterial({ color: 0x6fae4e }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    const road = new THREE.Mesh(
      new THREE.RingGeometry(R_IN, R_OUT, 96),
      new THREE.MeshLambertMaterial({ color: 0x3a3a42 }),
    );
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.02;
    this.scene.add(road);

    // dashed center line
    const dashMat = new THREE.MeshLambertMaterial({ color: 0xf5f0e6 });
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU;
      const dash = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 0.5), dashMat);
      dash.position.set(Math.cos(a) * TRACK_R, 0.05, Math.sin(a) * TRACK_R);
      dash.rotation.y = -(a + Math.PI / 2); // long axis along the track tangent
      this.scene.add(dash);
    }

    // start/finish line
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(TRACK_W, 0.06, 1.6),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
    );
    line.rotation.y = -Math.PI / 2; // cross the track at the start
    line.position.set(0, 0.06, TRACK_R);
    this.scene.add(line);

    // trees: cones on trunks, kept off the road
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x7a5230 });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x2e7d3a });
    const trunkGeo = new THREE.CylinderGeometry(0.4, 0.5, 2.4, 5);
    const leafGeo = new THREE.ConeGeometry(2.2, 5, 6);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) {
      const a = rnd() * TAU;
      const inside = rnd() < 0.4;
      const d = inside ? 8 + rnd() * (R_IN - 14) : R_OUT + 6 + rnd() * 120;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const s = 0.7 + rnd() * 1.3;
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.2;
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.position.y = 4.4;
      tree.add(trunk, leaf);
      tree.position.set(x, 0, z);
      tree.scale.setScalar(s);
      this.scene.add(tree);
    }

    // far mountains
    const mtnMat = new THREE.MeshLambertMaterial({ color: 0x7d8aa0 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + 0.2;
      const d = 240 + (i % 3) * 30;
      const h = 50 + ((i * 37) % 45);
      const mtn = new THREE.Mesh(new THREE.ConeGeometry(35 + (i % 4) * 10, h, 5), mtnMat);
      mtn.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d);
      this.scene.add(mtn);
    }
  }

  private buildCar() {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 1, 2.2),
      new THREE.MeshLambertMaterial({ color: 0xd42a2a }),
    );
    body.position.y = 0.9;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(2, 0.9, 1.8),
      new THREE.MeshLambertMaterial({ color: 0x22242c }),
    );
    cabin.position.set(-0.3, 1.8, 0);
    const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.5, 10);
    const wheelMat = new THREE.MeshLambertMaterial({ color: 0x141414 });
    const wheelPos: [number, number][] = [
      [1.4, 1.2],
      [1.4, -1.2],
      [-1.4, 1.2],
      [-1.4, -1.2],
    ];
    for (const [x, z] of wheelPos) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.rotation.x = Math.PI / 2;
      w.position.set(x, 0.55, z);
      this.wheels.push(w);
      this.car.add(w);
    }
    this.car.add(body, cabin);
    this.scene.add(this.car);
  }

  reset() {
    this.pos.set(0, TRACK_R);
    this.heading = Math.PI; // tangent at the start, toward increasing angle
    this.speed = 0;
    this.steer = 0;
    this.throttle = 0;
    this.progress = 0;
    this.lap = 0;
    this.lapStart = this.now;
    this.lastLapMsg = null;
    this.angle = Math.atan2(this.pos.y, this.pos.x);
    this.syncCar();
  }

  restart() {
    this.reset();
    this.paused = false;
    this.lapStart = this.now;
  }

  command(cmd: Command) {
    if (cmd === 'gas') {
      this.throttle = 1;
    } else if (cmd === 'brake') {
      this.throttle = 0;
      this.brakeUntil = this.now + 1.6;
    } else if (cmd === 'stop') {
      this.throttle = 0;
      this.brakeUntil = this.now + 6;
    } else if (cmd === 'left') {
      this.steer = -1; // increasing heading is a right turn in the driver's frame
    } else if (cmd === 'right') {
      this.steer = 1;
    } else if (cmd === 'straight') {
      this.steer = 0;
    } else if (cmd === 'boost') {
      this.boostUntil = this.now + 2.5;
    }
  }

  private frame(t: number) {
    const dt = Math.min((t - this.now) / 1000, 0.05);
    this.now = t;
    if (!this.paused && dt > 0) this.step(dt);
    this.syncCar();

    // chase camera
    const fwd = new THREE.Vector3(Math.cos(this.heading), 0, Math.sin(this.heading));
    const camPos = this.car.position.clone().addScaledVector(fwd, -11).add(new THREE.Vector3(0, 6, 0));
    this.camera.position.lerp(camPos, 1 - Math.pow(0.001, dt));
    this.camera.lookAt(this.car.position.x, 1.5, this.car.position.z);

    this.renderer.render(this.scene, this.camera);

    const d = this.pos.length();
    this.onHud({
      speed: Math.round(this.speed * 3.6),
      lap: this.lap,
      lapTime: this.paused ? 0 : (t - this.lapStart) / 1000,
      best: this.best,
      offTrack: d < R_IN || d > R_OUT,
      boost: t < this.boostUntil,
    });
  }

  private step(dt: number) {
    const boosting = this.now < this.boostUntil;
    const maxSpeed = boosting ? 58 : 38;
    const accel = boosting ? 34 : 18;

    // steering decays so "left" lasts a moment, then the car straightens
    this.steer = THREE.MathUtils.damp(this.steer, 0, 1.1, dt);

    const d = this.pos.length();
    const off = d < R_IN || d > R_OUT;
    const grip = off ? 0.25 : 1;

    if (this.now < this.brakeUntil || (this.speed <= 0.01 && this.throttle === 0)) {
      this.speed = Math.max(0, this.speed - 40 * dt);
    } else if (this.throttle > 0) {
      this.speed = Math.min(maxSpeed * (off ? 0.35 : 1), this.speed + accel * dt);
    } else {
      this.speed = Math.max(0, this.speed - 9 * dt);
    }

    const turn = this.steer * 1.9 * grip * Math.min(1, this.speed / 8) * dt;
    this.heading += turn;
    this.pos.x += Math.cos(this.heading) * this.speed * dt;
    this.pos.y += Math.sin(this.heading) * this.speed * dt;

    // lap progress: accumulate unwrapped angle around the track center
    const a = Math.atan2(this.pos.y, this.pos.x);
    let delta = a - this.angle;
    if (delta > Math.PI) delta -= TAU;
    if (delta < -Math.PI) delta += TAU;
    this.progress += delta;
    this.angle = a;
    const lap = Math.floor(this.progress / TAU);
    if (lap > this.lap) {
      this.lap = lap;
      const time = (this.now - this.lapStart) / 1000;
      this.lapStart = this.now;
      if (this.best === null || time < this.best) {
        this.best = time;
        localStorage.setItem('voice-racer-best', String(time));
        this.lastLapMsg = `New best lap: ${time.toFixed(2)}s`;
      } else {
        this.lastLapMsg = `Lap ${this.lap}: ${time.toFixed(2)}s`;
      }
    } else if (lap < this.lap) {
      this.lap = lap; // went backwards over the line
    }

    for (const w of this.wheels) w.rotation.y += this.speed * dt * 1.8;
  }

  private syncCar() {
    this.car.position.set(this.pos.x, 0, this.pos.y);
    this.car.rotation.y = -this.heading; // car model faces +X at rotation 0... three's -Z is forward by convention; we built it along X
    this.car.rotation.z = -this.steer * 0.06;
  }

  private resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}