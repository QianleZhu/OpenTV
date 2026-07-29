"use client"

// 「一人片场」:一个机器人小创作者(RobotExpressive,CC0,自带动画剪辑)在四个工位
// 之间真实走位干活——滚动 = 镜头横移跟拍:
//   ①写字台写剧本(Sitting)→ 走 → ②分镜板前排分镜(Idle,板上贴真剧照)
//   → 走 → ③摄影机后开拍(Idle,面向布景幕)→ 走 → ④剪辑台剪片(Sitting,屏幕亮着剧照)
// 工位道具 = 已下载的真模型(摄影机/电视)+ 浅色几何搭景(与站点同色系);
// 分镜板与剪辑屏直接贴 public/frames 的 AI 剧照纹理。
// bold-landing 用一条全页 ScrollTrigger 把进度写进 sceneState.progress,
// 这里每帧阻尼推进:角色位移、动画剪辑切换(crossfade)、镜头跟拍全由进度驱动。

import { useEffect, useRef } from "react"
import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"

type Damped = { current: number; target: number }

/// 全页滚动进度(0→1)。bold-landing 的 ScrollTrigger 写 target,tick 阻尼跟随。
export const sceneState: { progress: Damped } = { progress: { current: 0, target: 0 } }

/* ─── 时间轴:进度 → 段(工位驻留 / 行走),与 DOM 章节滚动位置对齐 ───
   页面纵向份额约:英雄 0–0.13 · 01写剧本 0.13–0.35 · 02排分镜 0.35–0.58 ·
   03开拍 0.58–0.81 · 04剪辑 0.81–1。off = 角色相对画面中心的落位
   (正 → 角色偏右,给左侧文案让位;01 章文案在右 → 角色偏左)。 */
const ST_X = [0, 5.2, 10.6, 17.4] // 写字台 / 分镜板 / 拍摄位 / 剪辑台(离拍摄位远些,布景幕不入画)
type Seg = {
  a: number
  b: number
  kind: "stay" | "walk"
  st?: number
  from?: number
  to?: number
  clip?: string
  rotY?: number
  off?: number
  camZ?: number
  camY?: number
}
const SEGS: Seg[] = [
  { a: 0.0, b: 0.13, kind: "stay", st: 0, clip: "Sitting", rotY: 0.35, off: 2.1, camZ: 7.0, camY: 1.5 },
  { a: 0.13, b: 0.3, kind: "stay", st: 0, clip: "Sitting", rotY: 0.35, off: -1.8, camZ: 5.6, camY: 1.4 }, // 同一桌,镜头横移重构图
  { a: 0.3, b: 0.37, kind: "walk", from: 0, to: 1 },
  { a: 0.37, b: 0.56, kind: "stay", st: 1, clip: "Idle", rotY: -0.5, off: 1.9, camZ: 5.8, camY: 1.6 },
  { a: 0.56, b: 0.63, kind: "walk", from: 1, to: 2 },
  { a: 0.63, b: 0.8, kind: "stay", st: 2, clip: "Idle", rotY: -0.25, off: 2.0, camZ: 7.2, camY: 1.6 },
  { a: 0.8, b: 0.86, kind: "walk", from: 2, to: 3 },
  { a: 0.86, b: 1.01, kind: "stay", st: 3, clip: "Sitting", rotY: 0.6, off: 1.9, camZ: 6.0, camY: 1.4 },
]
const smooth = (t: number) => t * t * (3 - 2 * t)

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
    camera.position.set(0, 1.5, 6.2)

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
    key.shadow.camera.right = 22
    key.shadow.camera.top = 8
    key.shadow.camera.bottom = -4
    const fill = new THREE.DirectionalLight(0xffe9d4, 0.7)
    fill.position.set(-5, 2, 4)
    const rim = new THREE.DirectionalLight(0xdbe7ff, 1.0)
    rim.position.set(-2, 6, -6)
    scene.add(key, fill, rim)

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ opacity: 0.2 }))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    let camRigMount: THREE.Group | null = null // ③工位三脚架,摄影机模型异步挂上

    /* ─── 材质小抄(与站点同色系) ─── */
    const white = new THREE.MeshStandardMaterial({ color: 0xfbfbfb, roughness: 0.55 })
    const ink = new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.5, metalness: 0.35 })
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

    /* ─── 道具:桌 + 凳(两处复用) ─── */
    // 桌子放在角色与观众之间(z=0.72),角色在 z=0 落座——不穿模,且观众能看清桌面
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
    function stool(x: number, z: number) {
      const g = new THREE.Group()
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.07, 20), blue)
      seat.position.y = 0.48
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.48, 10), ink)
      pole.position.y = 0.24
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 20), ink)
      base.position.y = 0.02
      g.add(seat, pole, base)
      g.position.set(x, 0, z)
      shadowed(g)
      scene.add(g)
      return g
    }

    /* ── ①写字台:纸页 ── */
    desk(ST_X[0], 0.12)
    stool(ST_X[0], 0)
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }))
    paper.rotation.x = -Math.PI / 2
    paper.rotation.z = 0.2
    paper.position.set(ST_X[0] + 0.1, 0.822, 0.72)
    paper.receiveShadow = true
    scene.add(paper)

    /* ── ②分镜板:立板 + 三张真剧照 + 蓝胶带 ── */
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

    /* ── ③拍摄位:真摄影机模型架上三脚架,面向布景幕(真剧照) ── */
    {
      // 布景幕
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
      backdrop.position.set(ST_X[2] + 1.0, 0, -1.75)
      backdrop.rotation.y = -0.2
      shadowed(backdrop)
      scene.add(backdrop)

      // 三脚架:三条腿从顶点(0,1.08,0)汇聚,脚距 0.42 —— 用向量对齐保证不「散架」
      const rig = new THREE.Group()
      const top = new THREE.Vector3(0, 1.08, 0)
      const yAxis = new THREE.Vector3(0, 1, 0)
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5
        const foot = new THREE.Vector3(Math.sin(a) * 0.42, 0, Math.cos(a) * 0.42)
        const dir = top.clone().sub(foot)
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, dir.length(), 8), ink)
        leg.position.copy(foot.clone().add(top).multiplyScalar(0.5))
        leg.quaternion.setFromUnitVectors(yAxis, dir.normalize())
        rig.add(leg)
      }
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 12), ink)
      head.position.y = 1.12
      rig.add(head)
      rig.position.set(ST_X[2] + 0.55, 0, -0.4)
      rig.rotation.y = -0.35
      shadowed(rig)
      scene.add(rig)
      camRigMount = rig // 摄影机模型挂载点
    }

    /* ── ④剪辑台:桌 + 双屏(亮着剧照,面向观众)+ 电视(真模型,播出成片) ── */
    desk(ST_X[3] + 0.15, -0.12)
    stool(ST_X[3], 0)
    {
      const mon = (src: string, x: number, ry: number, w = 0.78) => {
        const g = new THREE.Group()
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, w * 0.58, 0.045), ink)
        const screen = new THREE.Mesh(
          new THREE.PlaneGeometry(w * 0.94, w * 0.52),
          new THREE.MeshBasicMaterial({ map: still(src) }), // 自发光感:不吃光照,像真在播
        )
        screen.position.z = 0.024
        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.22, 10), ink)
        stand.position.y = -w * 0.29 - 0.11
        g.add(body, screen, stand)
        g.position.set(x, 0.78 + 0.22 + w * 0.29, 0.68) // 立在剪辑桌上,屏幕朝观众
        g.rotation.y = ry
        shadowed(g)
        scene.add(g)
      }
      mon("/frames/ep2.jpg", ST_X[3] + 0.02, 0.3)
      mon("/frames/ep4.jpg", ST_X[3] + 0.8, 0.1, 0.62)
    }

    /* ─── 真模型:摄影机(架上三脚架)+ 电视(剪辑台旁,屏幕贴成片) ─── */
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    let disposed = false
    const fit = (obj: THREE.Object3D, h: number) => {
      const box = new THREE.Box3().setFromObject(obj)
      const size = box.getSize(new THREE.Vector3())
      obj.scale.setScalar(h / size.y)
      const b2 = new THREE.Box3().setFromObject(obj)
      obj.position.set(-(b2.min.x + b2.max.x) / 2, -b2.min.y, -(b2.min.z + b2.max.z) / 2)
    }
    loader.loadAsync("/models/video-camera.glb").then((gltf) => {
      if (disposed || !camRigMount) return
      const m = gltf.scene
      fit(m, 0.62)
      m.position.y = 1.16
      m.rotation.y = Math.PI // 镜头朝 -Z(对布景幕)
      shadowed(m)
      camRigMount.add(m)
    })
    loader.loadAsync("/models/television.glb").then((gltf) => {
      if (disposed) return
      const g = new THREE.Group()
      const m = gltf.scene
      fit(m, 1.05)
      shadowed(m)
      g.add(m)
      // 电视屏上贴成片(尺寸目测对位老电视屏区)
      const play = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.5), new THREE.MeshBasicMaterial({ map: still("/frames/ep1.jpg") }))
      play.position.set(-0.06, 0.62, 0.42)
      g.add(play)
      g.position.set(ST_X[3] + 2.15, 0, -0.5)
      g.rotation.y = -0.5
      scene.add(g)
    })

    /* ─── 主角机器人 + 动画状态机 ─── */
    let robot: THREE.Group | null = null
    let mixer: THREE.AnimationMixer | null = null
    const actions = new Map<string, THREE.AnimationAction>()
    let activeClip = ""
    loader.loadAsync("/models/robot.glb").then((gltf) => {
      if (disposed) return
      robot = gltf.scene
      const box = new THREE.Box3().setFromObject(robot)
      robot.scale.setScalar(1.55 / box.getSize(new THREE.Vector3()).y)
      // 换品牌蓝涂装(原模型主色是玩具黄)
      robot.traverse((c) => {
        const mesh = c as THREE.Mesh
        const mat = mesh.material as THREE.MeshStandardMaterial | undefined
        if (mesh.isMesh && mat?.name === "Main") mat.color.set(0x3d6fe0)
      })
      shadowed(robot)
      scene.add(robot)
      mixer = new THREE.AnimationMixer(robot)
      for (const clip of gltf.animations) actions.set(clip.name, mixer.clipAction(clip))
      play("Sitting")
    })
    const play = (name: string) => {
      if (name === activeClip) return
      const next = actions.get(name) ?? actions.get("Idle")
      if (!next) return
      const prev = actions.get(activeClip)
      next.reset().fadeIn(0.25).play()
      prev?.fadeOut(0.25)
      activeClip = name
    }

    /* ─── 指针视差 / resize ─── */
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
    let prevX = 0
    const cam = { x: { current: 0, target: 0 }, z: { current: 6.2, target: 6.2 }, y: { current: 1.5, target: 1.5 } }
    const damp = (v: Damped, ease: number, dt: number) => {
      v.current += (v.target - v.current) * (1 - Math.pow(1 - ease, dt * 60))
    }

    const tick = () => {
      timer.update()
      const dt = Math.min(timer.getDelta(), 0.1)
      damp(sceneState.progress, 0.075, dt)
      const p = reduced ? 0.05 : sceneState.progress.current

      // 找当前段 → 角色 x / 剪辑 / 面向 / 镜头(含构图偏移)
      const seg = SEGS.find((s) => p >= s.a && p < s.b) ?? SEGS[SEGS.length - 1]
      let rx = 0
      let rry = 0
      let off = 0
      if (seg.kind === "stay") {
        rx = ST_X[seg.st ?? 0]
        rry = seg.rotY ?? 0
        off = seg.off ?? 1.9
        cam.z.target = seg.camZ ?? 6.2
        cam.y.target = seg.camY ?? 1.5
        play(seg.clip ?? "Idle")
      } else {
        const t = smooth((p - seg.a) / (seg.b - seg.a))
        rx = ST_X[seg.from!] + (ST_X[seg.to!] - ST_X[seg.from!]) * t
        rry = Math.PI / 2 // 行走朝 +X
        off = 0 // 行走时居中跟拍
        cam.z.target = 7.8
        cam.y.target = 1.7
        play("Walking")
      }

      if (robot) {
        robot.position.x += (rx - robot.position.x) * (1 - Math.pow(1 - 0.14, dt * 60))
        const speed = Math.abs(robot.position.x - prevX) / Math.max(dt, 1e-4)
        prevX = robot.position.x
        // 行走剪辑速度贴合真实位移;驻留剪辑正常播放
        const walkAct = actions.get("Walking")
        if (walkAct && activeClip === "Walking") walkAct.timeScale = THREE.MathUtils.clamp(speed * 0.9, 0.4, 2.6)
        const targetRy = activeClip === "Walking" ? rry : rry + (reduced ? 0 : Math.sin(timer.getElapsed() * 0.6) * 0.05)
        robot.rotation.y += (targetRy - robot.rotation.y) * (1 - Math.pow(1 - 0.12, dt * 60))
      }
      mixer?.update(dt)

      const f = 1 - Math.pow(1 - 0.06, dt * 60)
      mouse.cx += (mouse.tx - mouse.cx) * f
      mouse.cy += (mouse.ty - mouse.cy) * f
      cam.x.target = (robot?.position.x ?? 0) - off // off 为负 → 视野中心左移 → 角色落在画面右侧
      damp(cam.x, 0.08, dt)
      damp(cam.z, 0.06, dt)
      damp(cam.y, 0.06, dt)
      camera.position.set(cam.x.current + mouse.cx * 0.3, cam.y.current - mouse.cy * 0.15, cam.z.current)
      camera.lookAt(cam.x.current, 1.05, 0)

      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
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
