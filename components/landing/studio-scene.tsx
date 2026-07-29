"use client"

// 「一人片场」v3:Pirate Kit 骷髅人(Quaternius,CC0)在四个工位之间自主走位干活。
//   开场:面向观众打招呼——挥手,隔几秒蹦一下(Jump_Idle + 手动弹跳弧线)
//   ①写字台写剧本(站)→ ②分镜板排镜 → ③摄影机后开拍 → ④背对观众站在 iMac 前剪辑,
//     时不时摇头表示「这剪得不对」(No 剪辑)——真实创作者日常
// 全程站立(不再有坐姿对位问题);滚动只决定目标工位,角色恒速自主行走。
// 模型剪辑名是长串(CharacterArmature|...|Wave|...),按段名匹配注册。

import { useEffect, useRef } from "react"
import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"

type Damped = { current: number; target: number }

/// 全页滚动进度(0→1),bold-landing 写 target
export const sceneState: { progress: Damped } = { progress: { current: 0, target: 0 } }

/* ─── 时间轴(与 DOM 章节滚动份额对齐)。gag = 驻留时的周期性小动作 ─── */
const ST_X = [0, 5.2, 10.6, 17.4] // 写字台 / 分镜板 / 拍摄位 / 剪辑台
type Seg = {
  a: number
  b: number
  st: number
  clip: string
  rotY: number
  off: number
  camZ: number
  camY: number
  gag?: { clip: string; every: number; hop?: boolean }
}
const STAYS: Seg[] = [
  // 开场:正对观众挥手(桌子在他身后,正面无遮挡),每 6s 轻轻蹦一下
  { a: 0.0, b: 0.13, st: 0, clip: "Wave", rotY: 0, off: 2.1, camZ: 7.0, camY: 1.5, gag: { clip: "Jump_Idle", every: 6, hop: true } },
  // 写剧本:保持正向面对观众(桌在身后作陈设)
  { a: 0.13, b: 0.3, st: 0, clip: "Idle", rotY: 0.2, off: -1.8, camZ: 5.6, camY: 1.5 },
  { a: 0.37, b: 0.56, st: 1, clip: "Idle", rotY: -0.5, off: 1.9, camZ: 5.8, camY: 1.6 },
  { a: 0.63, b: 0.8, st: 2, clip: "Idle", rotY: 2.6, off: 2.0, camZ: 7.2, camY: 1.6 },
  // 结尾:背对观众在 iMac 前,每 6s 摇头(剪辑创作者的自我怀疑);镜头略抬,越过头骨看屏
  { a: 0.86, b: 1.01, st: 3, clip: "Idle", rotY: Math.PI, off: 1.9, camZ: 6.7, camY: 1.85, gag: { clip: "No", every: 6 } },
]
const WALK_SPEED = 2.6 // 角色步速(世界单位/秒)——滚多快他都按这个速度走

export function StudioScene() {
  const mountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const coarse = window.matchMedia("(pointer: coarse)").matches

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setClearColor(0x000000, 0)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.VSMShadowMap
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 80)
    camera.position.set(0, 1.5, 7)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    scene.environmentIntensity = 0.9
    pmrem.dispose()

    const key = new THREE.DirectionalLight(0xffffff, 2.3)
    key.position.set(4, 7, 5)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.radius = 16
    key.shadow.blurSamples = 16
    key.shadow.camera.near = 1
    key.shadow.camera.far = 30
    key.shadow.camera.left = -6
    key.shadow.camera.right = 24
    key.shadow.camera.top = 8
    key.shadow.camera.bottom = -4
    const fill = new THREE.DirectionalLight(0xffe9d4, 0.7)
    fill.position.set(-5, 2, 4)
    const rim = new THREE.DirectionalLight(0xdbe7ff, 1.0)
    rim.position.set(-2, 6, -6)
    scene.add(key, fill, rim)

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 40), new THREE.ShadowMaterial({ opacity: 0.2 }))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    /* ─── 材质 ─── */
    const white = new THREE.MeshStandardMaterial({ color: 0xfbfbfb, roughness: 0.55 })
    const ink = new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.5, metalness: 0.35 })
    const alu = new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.35, metalness: 0.8 })
    const blue = new THREE.MeshStandardMaterial({ color: 0x3d6fe0, roughness: 0.45 })
    const texLoader = new THREE.TextureLoader()
    const still = (src: string) => {
      const t = texLoader.load(src)
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 4
      return t
    }
    const shadowed = (o: THREE.Object3D) =>
      o.traverse((c) => {
        const m = c as THREE.Mesh
        if (m.isMesh) {
          m.castShadow = true
          m.receiveShadow = true
        }
      })

    /* ─── 道具 ─── */
    function desk(x: number, rotY = 0, z = 0.72) {
      const g = new THREE.Group()
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.07, 0.85), white)
      top.position.y = 0.78
      g.add(top)
      for (const [lx, lz] of [
        [-0.76, -0.34],
        [0.76, -0.34],
        [-0.76, 0.34],
        [0.76, 0.34],
      ]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.78, 10), ink)
        leg.position.set(lx, 0.39, lz)
        g.add(leg)
      }
      g.position.set(x, 0, z)
      g.rotation.y = rotY
      shadowed(g)
      scene.add(g)
      return g
    }
    function tripod(x: number, z: number, topY = 1.18) {
      const g = new THREE.Group()
      const top = new THREE.Vector3(0, topY, 0)
      const yAxis = new THREE.Vector3(0, 1, 0)
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5
        const foot = new THREE.Vector3(Math.sin(a) * 0.4, 0, Math.cos(a) * 0.4)
        const dir = top.clone().sub(foot)
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, dir.length(), 8), ink)
        leg.position.copy(foot.clone().add(top).multiplyScalar(0.5))
        leg.quaternion.setFromUnitVectors(yAxis, dir.normalize())
        g.add(leg)
      }
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 12), alu)
      head.position.y = topY + 0.05
      g.add(head)
      g.position.set(x, 0, z)
      shadowed(g)
      scene.add(g)
      return g
    }

    /* ── ①写字台(在角色身后:开场他正对观众无遮挡,写剧本时转身面向桌) ── */
    desk(ST_X[0], 0.12, -0.7)
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }))
    paper.rotation.x = -Math.PI / 2
    paper.rotation.z = 0.2
    paper.position.set(ST_X[0] + 0.1, 0.822, -0.7)
    paper.receiveShadow = true
    scene.add(paper)

    /* ── ②分镜板(真剧照 + 蓝胶带) ── */
    {
      const g = new THREE.Group()
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.6, 0.06), white)
      board.position.y = 1.55
      g.add(board)
      for (const lx of [-1.05, 1.05]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.55, 10), ink)
        leg.position.set(lx, 0.78, 0)
        g.add(leg)
      }
      ;["/frames/sc1.jpg", "/frames/sc2.jpg", "/frames/sc3.jpg"].forEach((src, i) => {
        const ph = new THREE.Mesh(
          new THREE.PlaneGeometry(0.68, 0.383),
          new THREE.MeshStandardMaterial({ map: still(src), roughness: 0.85 }),
        )
        ph.position.set(-0.78 + i * 0.78, 1.62 + (i === 1 ? 0.1 : -0.04), 0.036)
        ph.rotation.z = (i - 1) * 0.05
        g.add(ph)
        const tape = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.004), blue)
        tape.position.set(ph.position.x, ph.position.y + 0.21, 0.04)
        g.add(tape)
      })
      g.position.set(ST_X[1] + 0.85, 0, -0.35)
      g.rotation.y = -0.35
      shadowed(g)
      scene.add(g)
    }

    /* ── ③拍摄位:布景幕 + 现代摄影机(几何拼装)+ 柔光灯 ── */
    {
      const backdrop = new THREE.Group()
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(3.0, 1.7),
        new THREE.MeshStandardMaterial({ map: still("/frames/float-a.jpg"), roughness: 0.9 }),
      )
      screen.position.y = 1.65
      backdrop.add(screen)
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.1, 10), ink)
      bar.rotation.z = Math.PI / 2
      bar.position.y = 2.55
      backdrop.add(bar)
      for (const lx of [-1.5, 1.5]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.55, 10), ink)
        leg.position.set(lx, 1.275, 0)
        backdrop.add(leg)
      }
      backdrop.position.set(ST_X[2] + 1.1, 0, -2.7)
      backdrop.rotation.y = -0.12
      shadowed(backdrop)
      scene.add(backdrop)

      const rig = tripod(ST_X[2] + 0.7, -0.5)
      const cam = new THREE.Group()
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.52), ink)
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.24, 20), ink)
      lens.rotation.x = Math.PI / 2
      lens.position.set(0, 0, -0.36)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.012, 10, 24), blue)
      ring.position.set(0, 0, -0.48)
      const glass = new THREE.Mesh(
        new THREE.CircleGeometry(0.062, 20),
        new THREE.MeshPhysicalMaterial({ color: 0x1a2436, metalness: 0.2, roughness: 0.05, clearcoat: 1 }),
      )
      glass.position.set(0, 0, -0.481)
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.3), ink)
      handle.position.set(0, 0.19, -0.02)
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10), alu)
      grip.position.set(0, 0.14, 0.16)
      const monitor = new THREE.Mesh(
        new THREE.PlaneGeometry(0.3, 0.17),
        new THREE.MeshBasicMaterial({ map: still("/frames/float-a.jpg") }),
      )
      monitor.position.set(0.26, 0.05, 0.1)
      monitor.rotation.y = 0.9
      const monBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.19, 0.02), ink)
      monBack.position.set(0.265, 0.05, 0.093)
      monBack.rotation.y = 0.9
      cam.add(body, lens, ring, glass, handle, grip, monBack, monitor)
      cam.position.set(0, 1.35, 0)
      cam.rotation.y = -0.08
      shadowed(cam)
      rig.add(cam)

      const lightStand = tripod(ST_X[2] - 1.3, -1.5, 1.9)
      const softbox = new THREE.Group()
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.16), ink)
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(0.56, 0.56),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.9 }),
      )
      face.position.z = -0.085
      softbox.add(box, face)
      softbox.position.set(0, 2.0, 0)
      softbox.rotation.set(-0.25, Math.PI - 0.4, 0)
      shadowed(softbox)
      lightStand.add(softbox)
    }

    /* ── ④剪辑台:桌+iMac 在角色对面(z 负侧),角色背对观众 = 过肩镜头,屏幕朝观众 ── */
    desk(ST_X[3] + 0.15, 0.1, -0.66)
    {
      const cv = document.createElement("canvas")
      cv.width = 512
      cv.height = 330
      const ctx = cv.getContext("2d")
      const uiTex = new THREE.CanvasTexture(cv)
      uiTex.colorSpace = THREE.SRGBColorSpace
      const drawUI = (img?: HTMLImageElement) => {
        if (!ctx) return
        ctx.fillStyle = "#15171c"
        ctx.fillRect(0, 0, 512, 330)
        if (img) ctx.drawImage(img, 96, 18, 320, 180)
        else {
          ctx.fillStyle = "#2a2e37"
          ctx.fillRect(96, 18, 320, 180)
        }
        ctx.fillStyle = "#20232b"
        ctx.fillRect(10, 18, 76, 180)
        for (let i = 0; i < 4; i++) {
          ctx.fillStyle = "#343947"
          ctx.fillRect(16, 26 + i * 44, 64, 36)
        }
        ctx.fillStyle = "#20232b"
        ctx.fillRect(10, 212, 492, 104)
        const rows = [
          ["#3d6fe0", [0, 90, 140, 90, 60]],
          ["#5a8df0", [40, 60, 100, 150]],
          ["#8a94a8", [0, 200, 120]],
        ] as const
        rows.forEach(([color, blocks], r) => {
          let x = 18
          ;(blocks as readonly number[]).forEach((w, i) => {
            if (i % 2 === 0 && w > 0) {
              ctx.fillStyle = color as string
              ctx.fillRect(x, 222 + r * 30, w, 22)
            }
            x += w + 6
          })
        })
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(240, 214, 2, 100)
        uiTex.needsUpdate = true
      }
      drawUI()
      const img = new Image()
      img.onload = () => drawUI(img)
      img.src = "/frames/ep2.jpg"

      const mac = new THREE.Group()
      const display = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.78, 0.045), alu)
      const bezel = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.72), new THREE.MeshStandardMaterial({ color: 0x10131a, roughness: 0.4 }))
      bezel.position.z = 0.024
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.62), new THREE.MeshBasicMaterial({ map: uiTex }))
      screen.position.set(0, 0.02, 0.025)
      const chin = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.1), alu)
      chin.position.set(0, -0.31, 0.0251)
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.02), alu)
      foot.rotation.x = -0.5
      foot.position.set(0, -0.5, -0.12)
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.22), alu)
      base.position.set(0, -0.63, -0.05)
      mac.add(display, bezel, screen, chin, foot, base)
      // 屏幕默认朝 +Z(观众方向);角色站 z≈0 面向 -Z 看它 → 经典过肩机位
      mac.position.set(ST_X[3] + 0.15, 0.78 + 0.66, -0.6)
      mac.rotation.y = 0.06
      shadowed(mac)
      scene.add(mac)

      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.02, 0.17), alu)
      kb.position.set(ST_X[3] + 0.12, 0.825, -0.42)
      kb.rotation.y = 0.06
      kb.castShadow = true
      scene.add(kb)
    }

    /* ─── 主角:Pirate Kit 骷髅人(隐藏随身短刀;剪辑名按段匹配注册) ─── */
    let robot: THREE.Group | null = null
    let mixer: THREE.AnimationMixer | null = null
    const actions = new Map<string, THREE.AnimationAction>()
    let activeClip = ""
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    let disposed = false
    loader.loadAsync("/models/skeleton.glb").then((gltf) => {
      if (disposed) return
      robot = gltf.scene
      const box = new THREE.Box3().setFromObject(robot)
      robot.scale.setScalar(1.55 / box.getSize(new THREE.Vector3()).y)
      robot.position.x = ST_X[0]
      robot.traverse((c) => {
        if (/dagger|sword|weapon/i.test(c.name)) c.visible = false // 片场不带刀
      })
      shadowed(robot)
      scene.add(robot)
      mixer = new THREE.AnimationMixer(robot)
      // 长名 → 短键:"...|Wave|..." → "Wave"(Jump_Idle 先于 Jump 注册,避免误配)
      const KEYS = ["Jump_Idle", "Jump_Land", "Jump", "Idle", "Walk", "Run", "Wave", "No", "Yes", "Death", "Duck", "HitReact", "Punch"]
      for (const clip of gltf.animations) {
        const k = KEYS.find((key) => clip.name.includes(`|${key}|`) || clip.name.endsWith(`|${key}`))
        if (k && !actions.has(k)) actions.set(k, mixer!.clipAction(clip))
      }
      mixer.addEventListener("finished", onClipFinished)
      play("Wave")
    })

    /// 各剪辑的播放速度(动作观感的关键):挥手/呼吸都要慢下来才优雅
    const SPEED: Record<string, number> = { Idle: 0.5, Wave: 0.55, No: 0.75, Jump_Idle: 0.85, Walk: 1.35 }
    /// 播放剪辑;once=true 时播一次并定格(gag 小动作 / 姿势类)
    const play = (name: string, once = false) => {
      if (name === activeClip) return
      const next = actions.get(name) ?? actions.get("Idle")
      if (!next) return
      const prev = actions.get(activeClip)
      if (once || next.getClip().duration < 0.05) {
        next.setLoop(THREE.LoopOnce, 1)
        next.clampWhenFinished = true // 播到末帧定格,不重启(零长度剪辑循环重启 = 抽搐)
      } else {
        next.setLoop(THREE.LoopRepeat, Infinity)
        next.clampWhenFinished = false
      }
      next.timeScale = SPEED[name] ?? 1
      next.reset().fadeIn(0.25).play()
      prev?.fadeOut(0.25)
      activeClip = name
    }

    /// gag 小动作状态:结束后回到驻留基础剪辑
    const gag = { active: false, cooldown: 2.5, base: "Wave", hop: false, hopT: 0 }
    const onClipFinished = () => {
      if (!gag.active) return
      gag.active = false
      gag.hopT = 0
      play(gag.base)
    }

    /* ─── 指针 / resize ─── */
    const mouse = { cx: 0, cy: 0, tx: 0, ty: 0 }
    const onMouse = (e: MouseEvent) => {
      mouse.tx = (e.clientX / window.innerWidth - 0.5) * 2
      mouse.ty = (e.clientY / window.innerHeight - 0.5) * 2
    }
    if (!coarse && !reduced) window.addEventListener("mousemove", onMouse, { passive: true })
    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener("resize", onResize)

    /* ─── tick ─── */
    const timer = new THREE.Timer()
    let raf = 0
    const cam = { x: { current: ST_X[0] - 2.1, target: ST_X[0] - 2.1 }, z: { current: 7, target: 7 }, y: { current: 1.5, target: 1.5 } }
    const damp = (v: Damped, ease: number, dt: number) => {
      v.current += (v.target - v.current) * (1 - Math.pow(1 - ease, dt * 60))
    }
    const smoothT = (t: number) => {
      const c = Math.min(Math.max(t, 0), 1)
      return c * c * (3 - 2 * c)
    }
    /// 进度 → 机位(驻留段直接用;两段之间线性过渡)+ 目标工位
    const poseAt = (p: number) => {
      for (let i = 0; i < STAYS.length; i++) {
        const s = STAYS[i]
        if (p < s.a) {
          const prev = STAYS[Math.max(0, i - 1)]
          const t = smoothT((p - prev.b) / Math.max(s.a - prev.b, 1e-4))
          return {
            seg: s,
            x: ST_X[prev.st] + (ST_X[s.st] - ST_X[prev.st]) * t,
            off: prev.off + (s.off - prev.off) * t,
            camZ: prev.camZ + (s.camZ - prev.camZ) * t,
            camY: prev.camY + (s.camY - prev.camY) * t,
          }
        }
        if (p >= s.a && p < s.b) return { seg: s, x: ST_X[s.st], off: s.off, camZ: s.camZ, camY: s.camY }
      }
      const last = STAYS[STAYS.length - 1]
      return { seg: last, x: ST_X[last.st], off: last.off, camZ: last.camZ, camY: last.camY }
    }

    const tick = () => {
      timer.update()
      const dt = Math.min(timer.getDelta(), 0.1)
      damp(sceneState.progress, 0.09, dt)
      const p = reduced ? 0.05 : sceneState.progress.current
      const pose = poseAt(p)

      if (robot) {
        const targetX = ST_X[pose.seg.st]
        const dx = targetX - robot.position.x
        const dist = Math.abs(dx)
        if (dist > 0.04 && !gag.active) {
          // 恒速行走(与滚动速度解耦)
          robot.position.x += Math.sign(dx) * Math.min(dist, WALK_SPEED * dt)
          play("Walk")
          const face = dx > 0 ? Math.PI / 2 : -Math.PI / 2
          robot.rotation.y += (face - robot.rotation.y) * (1 - Math.pow(1 - 0.16, dt * 60))
          robot.position.y = 0
        } else {
          // 驻留:基础剪辑 + 周期性 gag 小动作(打招呼蹦跳 / 剪辑时摇头)
          if (!gag.active) {
            play(pose.seg.clip)
            gag.base = pose.seg.clip
            gag.cooldown -= dt
            if (pose.seg.gag && gag.cooldown <= 0) {
              gag.active = true
              gag.hop = !!pose.seg.gag.hop
              gag.cooldown = pose.seg.gag.every
              play(pose.seg.gag.clip, true)
            }
          }
          // 蹦跳弧线(Jump_Idle 配合手动位移,轻轻一蹦)
          if (gag.active && gag.hop) {
            gag.hopT += dt / 1.05
            robot.position.y = Math.sin(Math.min(gag.hopT, 1) * Math.PI) * 0.2
          } else {
            robot.position.y = 0
          }
          // 驻留:缓慢地左右看看(幅度大、频率低——不是急促的呼吸感)
          const sway = reduced || gag.active ? 0 : Math.sin(timer.getElapsed() * 0.32) * 0.16
          robot.rotation.y += (pose.seg.rotY + sway - robot.rotation.y) * (1 - Math.pow(1 - 0.08, dt * 60))
        }
      }
      mixer?.update(dt)

      const f = 1 - Math.pow(1 - 0.06, dt * 60)
      mouse.cx += (mouse.tx - mouse.cx) * f
      mouse.cy += (mouse.ty - mouse.cy) * f
      cam.x.target = pose.x - pose.off // off>0 → 角色落画面右侧
      cam.z.target = pose.camZ
      cam.y.target = pose.camY
      damp(cam.x, 0.08, dt)
      damp(cam.z, 0.06, dt)
      damp(cam.y, 0.06, dt)
      camera.position.set(cam.x.current + mouse.cx * 0.3, cam.y.current - mouse.cy * 0.15, cam.z.current)
      camera.lookAt(cam.x.current, 1.05, 0)

      // footer 临近时整个 3D 场景淡出退场(fixed 画布不该被页脚「盖脸」)
      const footer = document.querySelector("footer")
      if (footer) {
        const top = footer.getBoundingClientRect().top
        const fade = Math.min(Math.max((window.innerHeight - top) / (window.innerHeight * 0.45), 0), 1)
        mount.style.opacity = String(1 - fade)
      }

      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      mixer?.removeEventListener("finished", onClipFinished)
      window.removeEventListener("mousemove", onMouse)
      window.removeEventListener("resize", onResize)
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (mesh.isMesh) {
          mesh.geometry?.dispose()
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats) {
            for (const k in m) {
              const v = (m as unknown as Record<string, unknown>)[k]
              if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose()
            }
            m?.dispose()
          }
        }
      })
      envTex.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      mount.removeChild(renderer.domElement)
    }
  }, [])

  return <div ref={mountRef} aria-hidden className="pointer-events-none fixed inset-0 z-10" />
}
