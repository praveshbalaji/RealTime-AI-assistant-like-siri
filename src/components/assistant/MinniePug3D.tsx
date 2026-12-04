'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { Float, Sparkles } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { AssistantState } from '@/types/jarvis';

const TAG_COLORS: Record<AssistantState, string> = {
  idle: '#38bdf8',
  listening: '#f59e0b',
  thinking: '#7dd3fc',
  speaking: '#22d3ee',
  error: '#f87171',
};

/**
 * MinniePugModel — stylized 3D pug companion matching Minnie's character sheet:
 * fawn coat, dark muzzle & floppy ears, olive-green collar, glowing arc-reactor tag,
 * sci-fi earpiece mic, curled tail, and state-reactive animations.
 */
function MinniePugModel({ state }: { state: AssistantState }) {
  const rootRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const jawRef = useRef<THREE.Mesh>(null);
  const tailRef = useRef<THREE.Group>(null);
  const rightPawRef = useRef<THREE.Group>(null);
  const leftEyeRef = useRef<THREE.Group>(null);
  const rightEyeRef = useRef<THREE.Group>(null);
  const pendantMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const earMicMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const fur = '#e5c69b';
  const furLight = '#f0d8b6';
  const darkMask = '#2d201a';
  const earColor = '#251a15';
  const collarGreen = '#76893a';
  const padColor = '#2b1d17';
  const targetGlow = useMemo(() => new THREE.Color(TAG_COLORS[state]), [state]);

  useFrame((_, delta) => {
    const t = performance.now() / 1000;

    // Gentle body breathing
    if (rootRef.current) {
      const breathe = 1 + Math.sin(t * 2.4) * 0.015;
      rootRef.current.scale.set(breathe, 1 / Math.sqrt(breathe), breathe);
      rootRef.current.position.y =
        state === 'speaking' ? -0.42 + Math.abs(Math.sin(t * 7)) * 0.045 : -0.42 + Math.sin(t * 2) * 0.02;
    }

    // Expressive head tilt / bob
    if (headRef.current) {
      const targetRotZ = state === 'listening' ? 0.14 : state === 'thinking' ? -0.1 : Math.sin(t * 0.9) * 0.04;
      const targetRotY =
        state === 'listening'
          ? 0.08
          : state === 'thinking'
            ? Math.sin(t * 2.2) * 0.16
            : Math.sin(t * 0.7) * 0.12;
      const targetRotX = state === 'speaking' ? Math.sin(t * 9) * 0.05 : Math.sin(t * 1.4) * 0.02;
      headRef.current.rotation.z = THREE.MathUtils.lerp(headRef.current.rotation.z, targetRotZ, Math.min(1, delta * 5));
      headRef.current.rotation.y = THREE.MathUtils.lerp(headRef.current.rotation.y, targetRotY, Math.min(1, delta * 4));
      headRef.current.rotation.x = THREE.MathUtils.lerp(headRef.current.rotation.x, targetRotX, Math.min(1, delta * 6));
    }

    // Lip-sync chin movement while speaking
    if (jawRef.current) {
      const talk = state === 'speaking' ? Math.abs(Math.sin(t * 14)) * 0.05 : 0;
      jawRef.current.position.y = -0.16 - talk;
    }

    // Tail wag
    if (tailRef.current) {
      const wagSpeed = state === 'listening' || state === 'speaking' ? 11 : 4.2;
      tailRef.current.rotation.z = Math.sin(t * wagSpeed) * 0.18;
    }

    // Cute waving right paw when listening / speaking
    if (rightPawRef.current) {
      const raiseTarget = state === 'listening' ? 0.85 : state === 'speaking' ? 0.55 + Math.sin(t * 8) * 0.18 : 0;
      rightPawRef.current.rotation.x = THREE.MathUtils.lerp(
        rightPawRef.current.rotation.x,
        -raiseTarget,
        Math.min(1, delta * 6),
      );
      rightPawRef.current.rotation.z = THREE.MathUtils.lerp(
        rightPawRef.current.rotation.z,
        state === 'listening' ? -0.22 : 0,
        Math.min(1, delta * 6),
      );
    }

    // Realistic periodic blink every ~4s
    const blinkCycle = t % 4.2;
    const eyeScaleY = blinkCycle > 4.05 ? 0.12 : 1;
    if (leftEyeRef.current) leftEyeRef.current.scale.y = eyeScaleY;
    if (rightEyeRef.current) rightEyeRef.current.scale.y = eyeScaleY;

    // Collar pendant & ear-mic glow
    if (pendantMatRef.current) {
      pendantMatRef.current.color.lerp(targetGlow, Math.min(1, delta * 6));
      pendantMatRef.current.emissive.lerp(targetGlow, Math.min(1, delta * 6));
      pendantMatRef.current.emissiveIntensity =
        state === 'speaking' || state === 'listening' ? 2.4 + Math.sin(t * 8) * 0.6 : 1.6;
    }
    if (earMicMatRef.current) {
      earMicMatRef.current.color.lerp(targetGlow, Math.min(1, delta * 6));
      earMicMatRef.current.emissive.lerp(targetGlow, Math.min(1, delta * 6));
    }
  });

  return (
    <group ref={rootRef} position={[0, -0.42, 0]}>
      {/* Torso */}
      <mesh position={[0, 0.1, 0]}>
        <capsuleGeometry args={[0.42, 0.42, 16, 24]} />
        <meshStandardMaterial color={fur} roughness={0.78} />
      </mesh>
      {/* Cream chest patch */}
      <mesh position={[0, 0.12, 0.28]} scale={[0.72, 0.9, 0.55]}>
        <sphereGeometry args={[0.34, 24, 24]} />
        <meshStandardMaterial color={furLight} roughness={0.82} />
      </mesh>

      {/* Back seated legs */}
      <mesh position={[-0.3, -0.24, -0.04]} rotation={[0.2, 0, 0.15]}>
        <capsuleGeometry args={[0.14, 0.24, 12, 16]} />
        <meshStandardMaterial color={fur} roughness={0.78} />
      </mesh>
      <mesh position={[0.3, -0.24, -0.04]} rotation={[0.2, 0, -0.15]}>
        <capsuleGeometry args={[0.14, 0.24, 12, 16]} />
        <meshStandardMaterial color={fur} roughness={0.78} />
      </mesh>
      {/* Back feet */}
      <mesh position={[-0.31, -0.44, 0.14]} scale={[1, 0.65, 1.35]}>
        <sphereGeometry args={[0.12, 16, 16]} />
        <meshStandardMaterial color={furLight} roughness={0.8} />
      </mesh>
      <mesh position={[0.31, -0.44, 0.14]} scale={[1, 0.65, 1.35]}>
        <sphereGeometry args={[0.12, 16, 16]} />
        <meshStandardMaterial color={furLight} roughness={0.8} />
      </mesh>

      {/* Front left leg */}
      <group position={[0.21, 0.05, 0.24]}>
        <mesh position={[0, -0.23, 0]}>
          <capsuleGeometry args={[0.11, 0.34, 12, 16]} />
          <meshStandardMaterial color={fur} roughness={0.78} />
        </mesh>
        <mesh position={[0, -0.46, 0.06]} scale={[1, 0.65, 1.2]}>
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshStandardMaterial color={furLight} roughness={0.8} />
        </mesh>
      </group>

      {/* Front right leg (waves when listening/speaking) */}
      <group ref={rightPawRef} position={[-0.21, 0.05, 0.24]}>
        <mesh position={[0, -0.23, 0]}>
          <capsuleGeometry args={[0.11, 0.34, 12, 16]} />
          <meshStandardMaterial color={fur} roughness={0.78} />
        </mesh>
        <group position={[0, -0.46, 0.06]}>
          <mesh scale={[1, 0.65, 1.2]}>
            <sphereGeometry args={[0.12, 16, 16]} />
            <meshStandardMaterial color={furLight} roughness={0.8} />
          </mesh>
          {/* Cute paw pads visible when waving */}
          <mesh position={[0, -0.04, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.055, 12]} />
            <meshBasicMaterial color={padColor} />
          </mesh>
        </group>
      </group>

      {/* Curled cinnamon-roll tail */}
      <group ref={tailRef} position={[0, 0.04, -0.44]}>
        <mesh rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.13, 0.065, 12, 24, Math.PI * 1.65]} />
          <meshStandardMaterial color={fur} roughness={0.78} />
        </mesh>
      </group>

      {/* Olive-green collar + glowing arc-reactor tag */}
      <group position={[0, 0.44, 0.05]} rotation={[0.18, 0, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.37, 0.06, 16, 36]} />
          <meshStandardMaterial color={collarGreen} roughness={0.55} />
        </mesh>
        {/* Metal ring + pendant housing */}
        <mesh position={[0, -0.14, 0.38]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.13, 0.13, 0.045, 24]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.25} />
        </mesh>
        {/* Glowing pendant core */}
        <mesh position={[0, -0.14, 0.405]}>
          <sphereGeometry args={[0.09, 24, 24]} />
          <meshStandardMaterial
            ref={pendantMatRef}
            color={TAG_COLORS[state]}
            emissive={TAG_COLORS[state]}
            emissiveIntensity={1.8}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Pug Head */}
      <group ref={headRef} position={[0, 0.88, 0.1]}>
        {/* Skull */}
        <mesh scale={[1.08, 0.96, 1.0]}>
          <sphereGeometry args={[0.52, 32, 32]} />
          <meshStandardMaterial color={fur} roughness={0.78} />
        </mesh>

        {/* Forehead wrinkle folds */}
        <mesh position={[0, 0.24, 0.42]} scale={[1.25, 0.36, 0.4]}>
          <sphereGeometry args={[0.18, 16, 16]} />
          <meshStandardMaterial color="#cfa97a" roughness={0.82} />
        </mesh>
        <mesh position={[0, 0.16, 0.45]} scale={[1.15, 0.3, 0.35]}>
          <sphereGeometry args={[0.16, 16, 16]} />
          <meshStandardMaterial color="#b89062" roughness={0.85} />
        </mesh>

        {/* Dark pug muzzle mask */}
        <mesh position={[0, -0.08, 0.43]} scale={[1.18, 0.82, 0.72]}>
          <sphereGeometry args={[0.27, 24, 24]} />
          <meshStandardMaterial color={darkMask} roughness={0.75} />
        </mesh>
        {/* Animated lower chin/jaw */}
        <mesh ref={jawRef} position={[0, -0.18, 0.43]} scale={[0.9, 0.52, 0.65]}>
          <sphereGeometry args={[0.17, 16, 16]} />
          <meshStandardMaterial color={darkMask} roughness={0.75} />
        </mesh>

        {/* Glossy black nose */}
        <mesh position={[0, 0.01, 0.6]} scale={[1.25, 0.85, 0.8]}>
          <sphereGeometry args={[0.085, 20, 20]} />
          <meshStandardMaterial color="#0f0c0b" roughness={0.22} metalness={0.15} />
        </mesh>

        {/* Big expressive eyes */}
        <group ref={leftEyeRef} position={[-0.25, 0.12, 0.43]}>
          <mesh>
            <sphereGeometry args={[0.115, 24, 24]} />
            <meshStandardMaterial color="#1f120b" roughness={0.12} metalness={0.1} />
          </mesh>
          <mesh position={[0.03, 0.04, 0.095]}>
            <sphereGeometry args={[0.03, 12, 12]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>
        <group ref={rightEyeRef} position={[0.25, 0.12, 0.43]}>
          <mesh>
            <sphereGeometry args={[0.115, 24, 24]} />
            <meshStandardMaterial color="#1f120b" roughness={0.12} metalness={0.1} />
          </mesh>
          <mesh position={[0.03, 0.04, 0.095]}>
            <sphereGeometry args={[0.03, 12, 12]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>

        {/* Floppy dark ears */}
        <mesh position={[-0.47, 0.24, 0.04]} rotation={[0.15, 0.1, 0.5]} scale={[0.5, 0.95, 0.72]}>
          <sphereGeometry args={[0.24, 20, 20]} />
          <meshStandardMaterial color={earColor} roughness={0.82} />
        </mesh>
        <mesh position={[0.47, 0.24, 0.04]} rotation={[0.15, -0.1, -0.5]} scale={[0.5, 0.95, 0.72]}>
          <sphereGeometry args={[0.24, 20, 20]} />
          <meshStandardMaterial color={earColor} roughness={0.82} />
        </mesh>

        {/* Sci-fi earpiece mic on Minnie's right ear (viewer's left) */}
        <group position={[-0.51, 0.04, 0.12]} rotation={[0, -0.35, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.055, 0.055, 0.04, 16]} />
            <meshStandardMaterial color="#64748b" metalness={0.85} roughness={0.25} />
          </mesh>
          <mesh position={[-0.025, 0, 0]}>
            <sphereGeometry args={[0.035, 16, 16]} />
            <meshStandardMaterial
              ref={earMicMatRef}
              color={TAG_COLORS[state]}
              emissive={TAG_COLORS[state]}
              emissiveIntensity={2}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, -0.04, 0.09]} rotation={[0.4, 0, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.18, 8]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.3} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

export function MinniePug3D({
  state = 'idle',
  className,
}: {
  state?: AssistantState;
  className?: string;
}) {
  const glow = TAG_COLORS[state];
  return (
    <div className={className} aria-label={`Minnie 3D assistant state: ${state}`} role="img">
      <Canvas
        camera={{ position: [0, 0.35, 3.15], fov: 38 }}
        gl={{ antialias: true, alpha: true }}
        dpr={[1, 2]}
      >
        <ambientLight intensity={1.15} />
        <directionalLight position={[2.5, 4, 4]} intensity={1.6} color="#fff7ed" />
        <directionalLight position={[-3, 2, 2]} intensity={0.8} color="#e0f2fe" />
        <pointLight position={[0, 0.2, 2.2]} intensity={1.2} color={glow} distance={5} />
        <Float speed={1.1} rotationIntensity={0.08} floatIntensity={0.18}>
          <MinniePugModel state={state} />
        </Float>
        <Sparkles count={18} scale={3} size={1.2} speed={0.25} opacity={0.45} color={glow} />
      </Canvas>
    </div>
  );
}
