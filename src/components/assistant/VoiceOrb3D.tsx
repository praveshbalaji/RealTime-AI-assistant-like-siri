'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { Float, Sparkles, Trail } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { AssistantState } from '@/types/jarvis';

/**
 * VoiceOrb3D — Iron-Man "arc reactor" style 3D AI core.
 *
 * Composition (all audio/state-reactive):
 *  - Central glowing core sphere (emissive, breathing scale)
 *  - 4 concentric torus rings rotating at different speeds & axes (360° view)
 *  - 8 triangular "reactor segments" around the core (the iconic arc-reactor look)
 *  - Outer wireframe icosahedron shell (rotates slowly)
 *  - Orbiting electron particles with trails
 *  - Sparkles field for ambient glow
 *
 * State mapping:
 *  idle      — calm cyan, slow rotation
 *  listening — amber tint, faster rings, more particles
 *  thinking  — bright sky-blue, max spin, distortion pulse
 *  speaking  — pulsing scale (lip-sync), cyan trail
 *  error     — red, near-still
 */

const STATE_COLORS: Record<AssistantState, string> = {
  idle: '#22d3ee',
  listening: '#f59e0b',
  thinking: '#7dd3fc',
  speaking: '#67e8f9',
  error: '#f87171',
};

const STATE_SPEED: Record<AssistantState, number> = {
  idle: 0.25,
  listening: 0.9,
  thinking: 1.8,
  speaking: 1.2,
  error: 0.05,
};

const STATE_CORE_INTENSITY: Record<AssistantState, number> = {
  idle: 1.4,
  listening: 2.0,
  thinking: 2.8,
  speaking: 2.2,
  error: 0.8,
};

/** ReactorCore — the full assembly. */
function ReactorCore({ state }: { state: AssistantState }) {
  const color = STATE_COLORS[state];
  const speed = STATE_SPEED[state];
  const intensity = STATE_CORE_INTENSITY[state];

  const coreRef = useRef<THREE.Mesh>(null);
  const ringInnerRef = useRef<THREE.Mesh>(null);
  const ringMidRef = useRef<THREE.Mesh>(null);
  const ringOuterRef = useRef<THREE.Mesh>(null);
  const ringTiltRef = useRef<THREE.Mesh>(null);
  const shellRef = useRef<THREE.Mesh>(null);
  const segRef = useRef<THREE.Group>(null);

  const targetColor = useMemo(() => new THREE.Color(color), [color]);
  const segPositions = useMemo(() => {
    const arr: [number, number, number][] = [];
    const count = 8;
    const radius = 0.78;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      arr.push([Math.cos(a) * radius, 0, Math.sin(a) * radius]);
    }
    return arr;
  }, []);

  // Smooth color lerp refs
  const coreMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((_, delta) => {
    const t = performance.now() / 1000;

    // Breathing scale — stronger when speaking (lip-sync pulse)
    if (coreRef.current) {
      const pulse = state === 'speaking' ? 1 + Math.sin(t * 9) * 0.08 : 1 + Math.sin(t * 2) * 0.025;
      coreRef.current.scale.setScalar(pulse);
    }

    // Rings — each at a different speed & axis for the 360° rotating look
    if (ringInnerRef.current) {
      ringInnerRef.current.rotation.z += delta * speed * 1.4;
    }
    if (ringMidRef.current) {
      ringMidRef.current.rotation.z -= delta * speed * 1.0;
      ringMidRef.current.rotation.x = Math.PI / 2;
    }
    if (ringOuterRef.current) {
      ringOuterRef.current.rotation.z += delta * speed * 0.7;
      ringOuterRef.current.rotation.x = Math.PI / 2;
    }
    if (ringTiltRef.current) {
      ringTiltRef.current.rotation.y += delta * speed * 0.9;
      ringTiltRef.current.rotation.z = Math.PI / 4;
    }

    // Outer shell — slow spin on two axes for the 360° holographic feel
    if (shellRef.current) {
      shellRef.current.rotation.x += delta * speed * 0.4;
      shellRef.current.rotation.y += delta * speed * 0.55;
    }

    // Reactor segments — orbit slowly
    if (segRef.current) {
      segRef.current.rotation.y += delta * speed * 0.6;
    }

    // Color lerp on the core material for smooth state transitions
    if (coreMatRef.current) {
      coreMatRef.current.emissive.lerp(targetColor, 0.08);
      coreMatRef.current.color.lerp(targetColor, 0.08);
      coreMatRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        coreMatRef.current.emissiveIntensity,
        intensity,
        0.1,
      );
    }
  });

  return (
    <group>
      {/* Outer wireframe shell — the holographic containment field */}
      <mesh ref={shellRef}>
        <icosahedronGeometry args={[2.4, 1]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.32} />
      </mesh>

      {/* Tilted ring (off-axis, gives the 360° depth) */}
      <mesh ref={ringTiltRef}>
        <torusGeometry args={[2.0, 0.012, 8, 128]} />
        <meshBasicMaterial color={color} transparent opacity={0.45} />
      </mesh>

      {/* Outer equatorial ring */}
      <mesh ref={ringOuterRef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.65, 0.022, 12, 128]} />
        <meshBasicMaterial color={color} transparent opacity={0.7} />
      </mesh>

      {/* Mid ring */}
      <mesh ref={ringMidRef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.25, 0.018, 10, 96]} />
        <meshBasicMaterial color={color} transparent opacity={0.6} />
      </mesh>

      {/* Inner ring */}
      <mesh ref={ringInnerRef}>
        <torusGeometry args={[0.95, 0.014, 8, 96]} />
        <meshBasicMaterial color={color} transparent opacity={0.8} />
      </mesh>

      {/* Reactor segments — the 8 triangular pods around the core */}
      <group ref={segRef}>
        {segPositions.map((p, i) => (
          <mesh key={i} position={p} rotation={[0, -i * (Math.PI / 4), 0]}>
            <cylinderGeometry args={[0.16, 0.08, 0.05, 3]} />
            <meshStandardMaterial
              color={color}
              emissive={color}
              emissiveIntensity={intensity * 0.6}
              metalness={0.7}
              roughness={0.25}
              transparent
              opacity={0.92}
            />
          </mesh>
        ))}
      </group>

      {/* Central glowing core — the arc-reactor heart */}
      <mesh ref={coreRef}>
        <sphereGeometry args={[0.55, 64, 64]} />
        <meshStandardMaterial
          ref={coreMatRef}
          color={targetColor}
          emissive={targetColor}
          emissiveIntensity={intensity}
          roughness={0.08}
          metalness={0.85}
          transparent
          opacity={0.96}
        />
      </mesh>

      {/* Inner halo — a faint disc behind the core for the "reactor glow" */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.4, 0.7, 64]} />
        <meshBasicMaterial color={color} transparent opacity={0.25} side={THREE.DoubleSide} />
      </mesh>

      {/* Orbiting electrons with trails */}
      <Electron color={color} speed={speed * 1.6} radius={2.25} tilt={0.5} phase={0} />
      <Electron color={color} speed={speed * 1.3} radius={2.05} tilt={-0.4} phase={Math.PI} />
      <Electron color={color} speed={speed * 1.1} radius={1.85} tilt={0.9} phase={Math.PI / 2} />
    </group>
  );
}

function Electron({
  color,
  speed,
  radius,
  tilt,
  phase = 0,
}: {
  color: string;
  speed: number;
  radius: number;
  tilt: number;
  phase?: number;
}) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.getElapsedTime() * speed + phase;
    ref.current.position.set(
      Math.cos(t) * radius,
      Math.sin(t) * radius * Math.sin(tilt),
      Math.sin(t) * radius * Math.cos(tilt),
    );
  });
  return (
    <Trail width={1.4} length={6} color={color} attenuation={(w) => w * w}>
      <mesh ref={ref}>
        <sphereGeometry args={[0.055, 16, 16]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
    </Trail>
  );
}

function Scene({ state }: { state: AssistantState }) {
  const color = STATE_COLORS[state];
  return (
    <>
      <ambientLight intensity={0.5} />
      <pointLight position={[4, 4, 4]} intensity={2.5} color={color} />
      <pointLight position={[-4, -2, -2]} intensity={1.5} color={color} />
      <pointLight position={[0, 0, 0]} intensity={1.8} color={color} distance={6} />
      <Float speed={1.2} rotationIntensity={0.3} floatIntensity={0.5}>
        <ReactorCore state={state} />
      </Float>
      <Sparkles
        count={40}
        scale={5}
        size={1.4}
        speed={0.3}
        opacity={0.6}
        color={color}
      />
    </>
  );
}

export function VoiceOrb3D({
  state = 'idle',
  className,
}: {
  state?: AssistantState;
  className?: string;
}) {
  return (
    <div className={className} aria-label={`AI reactor state: ${state}`} role="img">
      <Canvas
        camera={{ position: [0, 1.2, 6], fov: 42 }}
        gl={{ antialias: true, alpha: true }}
        dpr={[1, 2]}
      >
        <Scene state={state} />
      </Canvas>
    </div>
  );
}

export { STATE_COLORS as ORB_STATE_COLORS };
