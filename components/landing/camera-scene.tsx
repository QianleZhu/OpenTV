"use client"

// 落地页主角:一台真 3D 古董摄影机(AntiqueCamera,CC0,Khronos 样例;
// 已用 Meshopt+WebP 压到 686KB)。固定全屏透明 WebGL 画布,浅色棚拍打光 +
// VSM 软接触阴影;滚动章节驱动它「走位」(GSAP 只写目标值,tick 里帧率无关阻尼)。
// 配方:.claude/skills/awwwards-3d PATTERNS #10/#12/#15 + ANTI_PATTERNS 全遵守。

import { useEffect, useRef } from "react"
import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"

/// 章节走位的共享目标值:bold-landing 里的 GSAP ScrollTrigger 直接 tween 这些 target,
/// tick 每帧阻尼逼近(绝不 snap)。模块级单例,仅落地页使用。
export const sceneState = {
  rotY: { current: 0.6, target: 0.6 },
  posX: { current: 1.6, target: 1.6 },
  camZ: { current: 7.2, target: 7.2 },
  camY: { current: 1.4, target: 1.4 },
}

export function CameraScene() {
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
    renderer.shadowMap.type = THREE.VSMShadowMap // 最软的接触阴影
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 60)
    camera.position.set(0, sceneState.camY.current, sceneState.camZ.current)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    scene.environmentIntensity = 0.9
    pmrem.dispose()

    // 三点棚光(浅色页面上模型要「立体但不脏」):冷主光投影 + 暖辅光 + 顶部轮廓
    const key = new THREE.DirectionalLight(0xffffff, 2.4)
    key.position.set(4, 7, 5)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.radius = 18
    key.shadow.blurSamples = 16
    key.shadow.camera.near = 1
    key.shadow.camera.far = 25
    key.shadow.camera.left = key.shadow.camera.bottom = -6
    key.shadow.camera.right = key.shadow.camera.top = 6
    const fill = new THREE.DirectionalLight(0xffe9d4, 0.7)
    fill.position.set(-5, 2, 4)
    const rim = new THREE.DirectionalLight(0xdbe7ff, 1.1)
    rim.position.set(-2, 6, -6)
    scene.add(key, fill, rim)

    // 影子接收地板(只显影不显面)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.22 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = 0
    floor.receiveShadow = true
    scene.add(floor)

    // 模型:加载 → 归一化(高 2.4,底座落地)→ 淡入(从 92% 缩放长到位)
    const group = new THREE.Group()
    group.position.x = sceneState.posX.current
    scene.add(group)
    let model: THREE.Group | null = null
    let appear = 0 // 0→1 入场
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    let disposed = false
    loader.loadAsync("/models/antique-camera.glb").then((gltf) => {
      if (disposed) return
      model = gltf.scene
      const box = new THREE.Box3().setFromObject(model)
      const size = box.getSize(new THREE.Vector3())
      const scale = 2.4 / size.y
      model.scale.setScalar(scale)
      const box2 = new THREE.Box3().setFromObject(model)
      model.position.y = -box2.min.y // 底座贴地,阴影才「接触」
      model.position.x = -(box2.min.x + box2.max.x) / 2
      model.position.z = -(box2.min.z + box2.max.z) / 2
      model.traverse((c) => {
        const mesh = c as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = true
          mesh.receiveShadow = true
        }
      })
      group.add(model)
    })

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

    const timer = new THREE.Timer()
    let elapsed = 0
    let raf = 0
    const damp = (v: { current: number; target: number }, ease: number, delta: number) => {
      v.current += (v.target - v.current) * (1 - Math.pow(1 - ease, delta * 60))
    }

    const tick = () => {
      timer.update()
      const delta = Math.min(timer.getDelta(), 0.1)
      elapsed += delta

      damp(sceneState.rotY, 0.07, delta)
      damp(sceneState.posX, 0.07, delta)
      damp(sceneState.camZ, 0.07, delta)
      damp(sceneState.camY, 0.07, delta)
      const f = 1 - Math.pow(1 - 0.06, delta * 60)
      mouse.cx += (mouse.tx - mouse.cx) * f
      mouse.cy += (mouse.ty - mouse.cy) * f

      // 入场:模型就绪后 0.9s 长到位
      if (model && appear < 1) appear = Math.min(1, appear + delta / 0.9)
      const a = 1 - Math.pow(1 - appear, 3)
      group.scale.setScalar(0.92 + 0.08 * a)
      group.position.x = sceneState.posX.current
      group.rotation.y = sceneState.rotY.current + (reduced ? 0 : Math.sin(elapsed * 0.4) * 0.04) + mouse.cx * 0.06
      group.rotation.z = reduced ? 0 : Math.sin(elapsed * 0.55) * 0.008

      camera.position.z = sceneState.camZ.current
      camera.position.y = sceneState.camY.current - mouse.cy * 0.18
      camera.position.x = mouse.cx * 0.35
      camera.lookAt(sceneState.posX.current * 0.55, 1.25, 0)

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
