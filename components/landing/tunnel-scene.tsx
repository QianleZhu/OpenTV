"use client"

// OpenTV 落地页 WebGL 场景:「帧隧道」(Active Theory 式 Tunnel archetype)。
// 滚动 = 镜头穿过一条由 16:9 金属画框组成的无尽隧道(画框 = 分镜/电视帧,点题 OpenTV),
// 雾中尽头一枚信号光核,滚到末段 bloom 涌出接 CTA。
//
// 技术配方来自 .claude/skills/awwwards-3d(Active Theory/Lusion 语言的实测配方):
//   - vanilla Three + 内置 EffectComposer(standalone postprocessing 库在 r170+ 有
//     Material.onBeforeRender 警告,被该 skill 明确否掉;这里用 three/addons 内置 pass)
//   - HDR(HalfFloat)目标 → RenderPass → UnrealBloom(0.45/0.4/0.82) → 渐晕 → OutputPass(ACES) → 胶片颗粒
//   - 一切运动走「帧率无关阻尼」:factor = 1 - (1-ease)^(delta*60);绝不 snap
//   - metalness>0 必须有环境:RoomEnvironment(免外部 HDRI)
//   - pixelRatio 封顶 2;移动端降 bloom;指针视差只在 pointer:fine;卸载时全量 dispose
//
// 画布 fixed 全屏垫底(pointer-events:none),DOM 内容在其上滚动。
// 滚动进度取 #ov-stage(叙事段)的高度归一,故事在 stage 内讲完,之后镜头停在光核前。

import { useEffect, useRef } from "react"
import * as THREE from "three"
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"
import { RenderPass } from "three/addons/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js"
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js"
import { OutputPass } from "three/addons/postprocessing/OutputPass.js"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"

const BG = 0x08090d // 与 --ov-bg 对齐的近黑

/// 16:9 帧环几何:外框 1.78×1.0,内孔 1.58×0.82,浅挤出。一份几何,InstancedMesh 复用。
function frameGeometry(): THREE.ExtrudeGeometry {
  const outer = new THREE.Shape()
  outer.moveTo(-0.89, -0.5)
  outer.lineTo(0.89, -0.5)
  outer.lineTo(0.89, 0.5)
  outer.lineTo(-0.89, 0.5)
  outer.closePath()
  const hole = new THREE.Path()
  hole.moveTo(-0.79, -0.41)
  hole.lineTo(0.79, -0.41)
  hole.lineTo(0.79, 0.41)
  hole.lineTo(-0.79, 0.41)
  hole.closePath()
  outer.holes.push(hole)
  const geo = new THREE.ExtrudeGeometry(outer, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 })
  geo.center()
  return geo
}

export function TunnelScene() {
  const mountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const coarse = window.matchMedia("(pointer: coarse)").matches
    const mobile = window.matchMedia("(max-width: 768px)").matches

    // ── renderer / scene / camera ──
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.18
    renderer.outputColorSpace = THREE.SRGBColorSpace
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(BG)
    scene.fog = new THREE.FogExp2(BG, 0.042) // 帧列没入黑暗,纵深的来源

    const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 260)
    camera.position.set(0, 0, 6)

    // 金属需要环境反射(skill 硬规则):RoomEnvironment,零外部资产
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    pmrem.dispose()

    // ── 帧隧道 ──
    const COUNT = 72
    const SPACING = 2.6
    const geo = frameGeometry()
    const steel = new THREE.MeshStandardMaterial({ color: 0x363c49, metalness: 1.0, roughness: 0.26, envMapIntensity: 1.7 })
    const frames = new THREE.InstancedMesh(geo, steel, COUNT)
    frames.frustumCulled = false

    // 发光帧(信号帧):HDR 颜色(>1)喂给 bloom;每隔一段一枚
    const glowMat = new THREE.MeshBasicMaterial()
    glowMat.color = new THREE.Color(0.35, 1.5, 2.3)
    const GLOW_EVERY = 7
    const glowCount = Math.floor(COUNT / GLOW_EVERY)
    const glowFrames = new THREE.InstancedMesh(geo, glowMat, glowCount)
    glowFrames.frustumCulled = false

    // 每帧的静态基座(位置/扭转/抖动)+ 动态自转速度
    type F = { z: number; rot: number; jx: number; jy: number; spin: number; scale: number }
    const meta: F[] = []
    for (let i = 0; i < COUNT; i++) {
      meta.push({
        z: -i * SPACING,
        rot: i * 0.085 + (i % 3) * 0.04, // 沿深度渐进扭转(隧道的螺旋感)
        jx: Math.sin(i * 12.9898) * 0.28,
        jy: Math.cos(i * 78.233) * 0.22,
        spin: 0.02 + ((i * 7) % 10) * 0.004,
        scale: 2.05 + Math.sin(i * 3.7) * 0.16,
      })
    }
    scene.add(frames, glowFrames)

    // 隧道尽头:信号光核(HDR 白青圆盘 + 光晕平面),越近 bloom 越涌
    const CORE_Z = -(COUNT + 6) * SPACING
    const core = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 64),
      (() => {
        const m = new THREE.MeshBasicMaterial()
        m.color = new THREE.Color(2.2, 3.4, 4.0)
        return m
      })(),
    )
    core.position.set(0, 0, CORE_Z)
    scene.add(core)

    // 冷主光 + 暖辅光(即便有环境,方向光给出反射的「棱线」)
    const key = new THREE.DirectionalLight(0xdfe9ff, 3.1)
    key.position.set(4, 6, 8)
    const rim = new THREE.DirectionalLight(0xffc9a0, 0.9)
    rim.position.set(-6, -3, -4)
    // 随镜头前行的青蓝点光:给洞口附近的金属一记冷色高光(Active Theory 式色彩点睛)
    const travel = new THREE.PointLight(0x86ccff, 26, 34, 1.8)
    scene.add(key, rim, travel)

    // ── 后期链(skill 的规范配方)──
    const hdrTarget = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType })
    const composer = new EffectComposer(renderer, hdrTarget)
    composer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1 : 2))
    composer.setSize(window.innerWidth, window.innerHeight)
    composer.addPass(new RenderPass(scene, camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), mobile ? 0.3 : 0.5, 0.4, 0.82)
    composer.addPass(bloom)
    const vignette = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uOffset: { value: 0.32 }, uDarkness: { value: 0.65 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        precision mediump float;
        uniform sampler2D tDiffuse; uniform float uOffset; uniform float uDarkness; varying vec2 vUv;
        void main(){
          vec4 c = texture2D(tDiffuse, vUv);
          float v = smoothstep(0.8, uOffset, length(vUv - 0.5));
          gl_FragColor = vec4(mix(c.rgb * (1.0 - uDarkness), c.rgb, v), c.a);
        }`,
    })
    composer.addPass(vignette)
    composer.addPass(new OutputPass())
    const grain = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uIntensity: { value: 0.055 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        precision mediump float;
        uniform sampler2D tDiffuse; uniform float uTime; uniform float uIntensity; varying vec2 vUv;
        float rand(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec4 c = texture2D(tDiffuse, vUv);
          gl_FragColor = vec4(c.rgb + (rand(vUv + fract(uTime)) - 0.5) * uIntensity, c.a);
        }`,
    })
    composer.addPass(grain)

    // ── 滚动/指针状态(全部阻尼,绝不 snap)──
    const state = {
      progress: { current: 0, target: 0 }, // 叙事段滚动进度 0→1
      mx: { current: 0, target: 0 },
      my: { current: 0, target: 0 },
    }
    const damp = (v: { current: number; target: number }, ease: number, delta: number) => {
      v.current += (v.target - v.current) * (1 - Math.pow(1 - ease, delta * 60))
    }

    const onScroll = () => {
      const stage = document.getElementById("ov-stage")
      const total = stage ? Math.max(stage.offsetHeight - window.innerHeight, 1) : 1
      state.progress.target = Math.min(Math.max(window.scrollY / total, 0), 1)
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })

    const onMouse = (e: MouseEvent) => {
      state.mx.target = (e.clientX / window.innerWidth - 0.5) * 2
      state.my.target = (e.clientY / window.innerHeight - 0.5) * 2
    }
    if (!coarse && !reduced) window.addEventListener("mousemove", onMouse, { passive: true })

    const onResize = () => {
      const w = window.innerWidth
      const h = window.innerHeight
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      renderer.setSize(w, h)
      composer.setSize(w, h)
    }
    window.addEventListener("resize", onResize)

    // ── tick ──
    const timer = new THREE.Timer() // r184:Clock 已弃用
    const m4 = new THREE.Matrix4()
    const quat = new THREE.Quaternion()
    const eulr = new THREE.Euler()
    const vpos = new THREE.Vector3()
    const vscl = new THREE.Vector3()
    // 镜头行程:停在光核前一段(bloom 已满但不穿帮)。起点贴近首帧,洞口包住视野
    const Z_START = 4.4
    const Z_END = CORE_Z + 26
    let raf = 0
    let elapsed = 0

    const tick = () => {
      timer.update()
      const delta = Math.min(timer.getDelta(), 0.1)
      elapsed += delta
      damp(state.progress, 0.07, delta)
      damp(state.mx, 0.06, delta)
      damp(state.my, 0.06, delta)
      const p = reduced ? 0.12 : state.progress.current

      // 镜头:深入 + 指针轻摆 + 随进度微 roll(影院感,幅度克制)
      camera.position.z = Z_START + (Z_END - Z_START) * p
      camera.position.x = state.mx.current * 0.55
      camera.position.y = -state.my.current * 0.4
      camera.rotation.z = p * 0.22 + state.mx.current * 0.015
      camera.lookAt(state.mx.current * 0.3, -state.my.current * 0.2, camera.position.z - 10)

      // 帧自转(delta 驱动,帧率无关);发光帧同步基座
      travel.position.set(camera.position.x, camera.position.y, camera.position.z - 7)

      let g = 0
      for (let i = 0; i < COUNT; i++) {
        const f = meta[i]
        const isGlow = i % GLOW_EVERY === 3 // 第一枚发光帧靠近洞口(z≈-7.8),雾里也看得见
        const rot = f.rot + (reduced ? 0 : elapsed * f.spin * (i % 2 === 0 ? 1 : -1))
        eulr.set(0, 0, rot)
        quat.setFromEuler(eulr)
        vpos.set(f.jx, f.jy, f.z)
        vscl.setScalar(f.scale)
        m4.compose(vpos, quat, vscl)
        if (isGlow && g < glowCount) {
          glowFrames.setMatrixAt(g, m4)
          g++
          // 发光帧位置上也放一枚微缩钢帧,叠出「灯管嵌在钢框里」的层次
          vscl.setScalar(f.scale * 1.045)
          m4.compose(vpos, quat, vscl)
        }
        frames.setMatrixAt(i, m4)
      }
      frames.instanceMatrix.needsUpdate = true
      glowFrames.instanceMatrix.needsUpdate = true

      // 尽头光核:靠近时轻微胀缩呼吸
      const near = Math.max(0, p - 0.7) / 0.3
      core.scale.setScalar(1 + near * 1.6 + (reduced ? 0 : Math.sin(elapsed * 1.4) * 0.04))

      grain.uniforms.uTime.value = elapsed
      composer.render()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    // ── 卸载:全量 dispose(skill 反模式 #12)──
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("mousemove", onMouse)
      window.removeEventListener("resize", onResize)
      geo.dispose()
      steel.dispose()
      glowMat.dispose()
      core.geometry.dispose()
      ;(core.material as THREE.Material).dispose()
      envTex.dispose()
      composer.dispose()
      hdrTarget.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      mount.removeChild(renderer.domElement)
    }
  }, [])

  return <div ref={mountRef} aria-hidden className="pointer-events-none fixed inset-0 z-0" />
}
