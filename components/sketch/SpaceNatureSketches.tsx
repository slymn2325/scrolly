'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { DimLine, type DomainSketchProps, HotspotPin, InkPath } from './SketchPrimitives';

export function SpaceNatureSketch({
  factId,
  lang,
  accentColor,
  active,
  shouldAnimate,
}: DomainSketchProps) {
  const isTr = lang === 'tr';

  switch (factId) {
    case 'space-01':
      // Venus retrograde 243d vs 225d solar orbit
      return (
        <g>
          <ellipse
            cx="155"
            cy="92"
            rx="105"
            ry="46"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />
          {/* Sun center */}
          <circle
            cx="155"
            cy="92"
            r="18"
            fill="#F59E0B"
            fillOpacity="0.22"
            stroke="#F59E0B"
            strokeWidth="2"
          />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line
              key={a}
              x1="155"
              y1="66"
              x2="155"
              y2="71"
              stroke="#F59E0B"
              strokeWidth="1.6"
              strokeLinecap="round"
              transform={`rotate(${a} 155 92)`}
            />
          ))}
          <text
            x="155"
            y="95"
            textAnchor="middle"
            fontSize="9"
            fontWeight="800"
            fill="currentColor"
          >
            {isTr ? 'GÜNEŞ' : 'SUN'}
          </text>
          {/* Orbiting Venus sketch */}
          <motion.g
            animate={shouldAnimate ? { rotate: active ? [0, -360] : [0, 360] } : undefined}
            transition={{ duration: active ? 9 : 6, repeat: Infinity, ease: 'linear' }}
            style={{ originX: '155px', originY: '92px' }}
          >
            <circle
              cx="255"
              cy="92"
              r="15"
              fill={accentColor}
              fillOpacity="0.25"
              stroke={accentColor}
              strokeWidth="2"
            />
            <path
              d="M 245 86 Q 255 90 265 86 M 244 96 Q 255 100 266 96"
              stroke={accentColor}
              strokeWidth="1.4"
              fill="none"
            />
            {/* Retrograde axial spin arrow */}
            <path
              d="M 244 73 A 14 14 0 0 1 267 73"
              stroke="#F43F5E"
              strokeWidth="1.8"
              fill="none"
            />
            <polygon points="242,73 247,70 247,76" fill="#F43F5E" />
          </motion.g>
          <DimLine
            x1="48"
            y1="152"
            x2="262"
            y2="152"
            label={
              active
                ? isTr
                  ? 'EKSEN: 243 GÜN (TERS ↺)'
                  : 'AXIS: 243d (RETROGRADE ↺)'
                : isTr
                  ? 'YÖRÜNGE: 225 GÜN'
                  : 'ORBIT: 225 DAYS'
            }
            color={accentColor}
          />
          <HotspotPin
            cx="255"
            cy="64"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'BATIDAN DOĞAR' : 'RISES WEST') : 'VENUS'}
            align="left"
          />
        </g>
      );

    case 'space-02':
      // Magnetar magnetic field elongating atoms at 1,000 km
      return (
        <g>
          {/* Magnetar core & twisted dipole loops */}
          <circle
            cx="96"
            cy="86"
            r="18"
            fill={accentColor}
            fillOpacity="0.28"
            stroke={accentColor}
            strokeWidth="2.2"
          />
          <motion.ellipse
            cx="96"
            cy="86"
            rx="44"
            ry="22"
            fill="none"
            stroke={accentColor}
            strokeDasharray="4 3"
            strokeWidth="1.6"
            animate={shouldAnimate ? { scale: active ? [1, 1.12, 1] : [1, 1.05, 1] } : undefined}
            transition={{ duration: 1.6, repeat: Infinity }}
          />
          <text x="96" y="89" textAnchor="middle" fontSize="8" fontWeight="900" fill="currentColor">
            10¹⁵ G
          </text>
          {/* Distorted needle-shaped atom cloud at 1,000 km */}
          <motion.ellipse
            cx="236"
            cy="86"
            rx={active ? 32 : 16}
            ry={active ? 4.5 : 14}
            fill="#F43F5E"
            fillOpacity="0.25"
            stroke="#F43F5E"
            strokeWidth="2"
            transition={{ type: 'spring', stiffness: 180 }}
          />
          <DimLine
            x1="96"
            y1="146"
            x2="236"
            y2="146"
            label={active ? (isTr ? 'ATOM → İĞNE FORMU' : 'ATOM → NEEDLE') : '1,000 KM'}
            color={accentColor}
          />
          <HotspotPin
            cx="236"
            cy="64"
            accentColor="#F43F5E"
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'BAĞLAR KOPAR' : 'BONDS BREAK') : 'ATOM ORBITAL'}
            align="left"
          />
        </g>
      );

    case 'space-03':
      // Titan slow-motion methane raindrops (6x slower than Earth)
      return (
        <g>
          <InkPath
            d="M 42 54 Q 78 36 118 46 Q 156 32 198 46 Q 242 36 278 56 Q 268 74 232 72 Q 160 80 88 72 Q 48 74 42 54 Z"
            stroke="#0284C7"
            fill="#38BDF8"
            shouldAnimate={shouldAnimate}
          />
          <text
            x="160"
            y="58"
            textAnchor="middle"
            fontSize="9"
            fontWeight="800"
            fill="currentColor"
          >
            TITAN CH₄ (
            {active
              ? '1.45 atm • 0.14 g'
              : isTr
                ? 'YOĞUN HAVA + AZ YERÇEKİMİ'
                : 'THICK AIR + LOW g'}
            )
          </text>
          {[
            { x: 96, y: 102, d: 0 },
            { x: 140, y: 112, d: 0.5 },
            { x: 184, y: 100, d: 1.0 },
            { x: 224, y: 114, d: 0.3 },
          ].map((dm, idx) => (
            <motion.g
              key={idx}
              animate={shouldAnimate ? { y: active ? [0, 22, 0] : [0, 12, 0] } : undefined}
              transition={{
                duration: active ? 4.2 : 3.2,
                repeat: Infinity,
                delay: dm.d,
                ease: 'easeInOut',
              }}
            >
              <path
                d={`M ${dm.x} ${dm.y - 11} C ${dm.x + 8} ${dm.y - 1} ${dm.x + 8} ${dm.y + 9} ${dm.x} ${dm.y + 9} C ${dm.x - 8} ${dm.y + 9} ${dm.x - 8} ${dm.y - 1} ${dm.x} ${dm.y - 11} Z`}
                fill="#38BDF8"
                fillOpacity="0.32"
                stroke={accentColor}
                strokeWidth="1.7"
              />
            </motion.g>
          ))}
          <DimLine
            x1="68"
            y1="156"
            x2="252"
            y2="156"
            label={
              active
                ? isTr
                  ? '≈ 1.6 m/s (6× YAVAŞ SÜZÜLME)'
                  : '≈ 1.6 m/s (6× SLOWER DRIFT)'
                : isTr
                  ? 'KAR TANESİ HIZI'
                  : 'SNOWFLAKE SPEED'
            }
            color={accentColor}
          />
        </g>
      );

    case 'space-04':
      // Moon footprints in 0 atm vacuum
      return (
        <g>
          {/* Regolith horizon */}
          <InkPath
            d="M 28 134 Q 95 126 160 134 Q 225 142 292 132"
            stroke="currentColor"
            strokeWidth="2"
            shouldAnimate={shouldAnimate}
          />
          {/* Hatch lines below soil */}
          {[42, 74, 106, 138, 170, 202, 234, 266].map((hx) => (
            <line
              key={hx}
              x1={hx}
              y1="138"
              x2={hx - 8}
              y2="150"
              stroke="currentColor"
              strokeOpacity="0.3"
              strokeWidth="1.2"
            />
          ))}
          {/* Bootprint tread top-down / isometric sketch */}
          <g transform="translate(118, 52)">
            <ellipse
              cx="42"
              cy="36"
              rx="34"
              ry="20"
              fill={accentColor}
              fillOpacity={active ? 0.25 : 0.14}
              stroke={accentColor}
              strokeWidth="2"
            />
            {[20, 28, 36, 44, 52, 60].map((lx) => (
              <line
                key={lx}
                x1={lx}
                y1="22"
                x2={lx}
                y2="50"
                stroke={accentColor}
                strokeWidth="1.8"
                strokeDasharray="3 2"
              />
            ))}
          </g>
          <HotspotPin
            cx="215"
            cy="52"
            accentColor="#10B981"
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'EROZYON = 0' : 'EROSION = 0') : 'P = 0 atm'}
            align="left"
          />
          <DimLine
            x1="88"
            y1="158"
            x2="232"
            y2="158"
            label={
              active ? (isTr ? '10+ MİLYON YIL KALICI' : '10M+ YEARS INTACT') : 'APOLLO 11 / 1969'
            }
            color={accentColor}
          />
        </g>
      );

    case 'space-05':
      // Sun holds 99.86% of Solar System mass
      return (
        <g>
          <motion.circle
            cx="126"
            cy="88"
            r={active ? 54 : 48}
            fill="#F59E0B"
            fillOpacity="0.24"
            stroke="#F59E0B"
            strokeWidth="2.4"
            strokeDasharray="6 3"
            animate={shouldAnimate ? { rotate: 360 } : undefined}
            transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}
            style={{ originX: '126px', originY: '88px' }}
          />
          <text
            x="126"
            y="86"
            textAnchor="middle"
            fontSize="14"
            fontWeight="900"
            fill="currentColor"
          >
            99.86%
          </text>
          <text
            x="126"
            y="100"
            textAnchor="middle"
            fontSize="8"
            fontWeight="700"
            fill="currentColor"
          >
            {isTr ? 'GÜNEŞ KÜTLESİ' : 'SOLAR MASS'}
          </text>
          {/* Tiny 0.14% slice magnification */}
          <line
            x1="184"
            y1="88"
            x2="238"
            y2="88"
            stroke="currentColor"
            strokeDasharray="3 2"
            strokeWidth="1.3"
          />
          <circle
            cx="256"
            cy="88"
            r={active ? 16 : 9}
            fill={accentColor}
            fillOpacity="0.22"
            stroke={accentColor}
            strokeWidth="1.8"
          />
          <circle cx="252" cy="86" r="2.5" fill={accentColor} />
          <circle cx="261" cy="91" r="1.5" fill="#3B82F6" />
          <HotspotPin
            cx="256"
            cy="64"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'TÜM GEZEGENLER: %0.14' : 'ALL PLANETS: 0.14%') : '0.14%'}
            align="left"
          />
        </g>
      );

    case 'space-06':
      // Cold welding in space vacuum
      return (
        <g>
          <motion.g
            animate={{ x: active ? 22 : 0 }}
            transition={{ type: 'spring', stiffness: 200, damping: 18 }}
          >
            <rect
              x="64"
              y="54"
              width="66"
              height="58"
              rx="8"
              fill={accentColor}
              fillOpacity="0.2"
              stroke="currentColor"
              strokeWidth="2"
            />
            <text
              x="97"
              y="86"
              textAnchor="middle"
              fontSize="10"
              fontWeight="800"
              fill="currentColor"
            >
              Fe / Cu
            </text>
          </motion.g>
          <motion.g
            animate={{ x: active ? -22 : 0 }}
            transition={{ type: 'spring', stiffness: 200, damping: 18 }}
          >
            <rect
              x="190"
              y="54"
              width="66"
              height="58"
              rx="8"
              fill={accentColor}
              fillOpacity="0.2"
              stroke="currentColor"
              strokeWidth="2"
            />
            <text
              x="223"
              y="86"
              textAnchor="middle"
              fontSize="10"
              fontWeight="800"
              fill="currentColor"
            >
              Fe / Cu
            </text>
          </motion.g>
          {active && (
            <motion.path
              d="M 152 62 L 166 74 L 154 84 L 168 96 L 154 106"
              stroke="#F59E0B"
              strokeWidth="2.5"
              fill="none"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
            />
          )}
          <DimLine
            x1="92"
            y1="142"
            x2="228"
            y2="142"
            label={
              active
                ? isTr
                  ? 'SOĞUK KAYNAK: ATOMİK BAĞ'
                  : 'COLD WELD: FUSED LATTICE'
                : isTr
                  ? 'OKSİT TABAKASI YOK'
                  : 'NO OXIDE LAYER'
            }
            color={accentColor}
          />
        </g>
      );

    case 'space-07':
      // Sagittarius B2 raspberry cloud molecule
      return (
        <g>
          <InkPath
            d="M 66 96 Q 60 64 94 56 Q 114 34 152 44 Q 190 32 216 58 Q 254 62 252 94 Q 258 126 218 130 Q 156 142 98 128 Q 62 126 66 96 Z"
            stroke={accentColor}
            fill={accentColor}
            shouldAnimate={shouldAnimate}
          />
          {/* Chemical skeleton HCOOC2H5 */}
          <g stroke="currentColor" strokeWidth="1.8">
            <line x1="126" y1="88" x2="152" y2="74" />
            <line x1="152" y1="74" x2="178" y2="88" />
            <line x1="178" y1="88" x2="204" y2="74" />
            <circle cx="126" cy="88" r="5" fill="#F43F5E" />
            <circle cx="152" cy="74" r="5" fill={accentColor} />
            <circle cx="178" cy="88" r="5" fill="#F43F5E" />
            <circle cx="204" cy="74" r="5" fill={accentColor} />
          </g>
          <HotspotPin
            cx="162"
            cy="52"
            accentColor="#F43F5E"
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'ETİL FORMAT (AHUDUDU)' : 'ETHYL FORMATE') : 'C₃H₆O₂'}
            align="top"
          />
          <DimLine
            x1="78"
            y1="154"
            x2="242"
            y2="154"
            label="SAGITTARIUS B2 • 26,000 ly"
            color={accentColor}
          />
        </g>
      );

    case 'space-08':
      // Saturn floats in water (0.687 g/cm3)
      return (
        <g>
          {/* Giant beaker tank */}
          <path
            d="M 64 46 L 64 148 L 256 148 L 256 46"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          {/* Water wave */}
          <path
            d="M 66 96 Q 98 88 130 96 Q 162 104 194 96 Q 226 88 254 96 L 254 146 L 66 146 Z"
            fill="#0EA5E9"
            fillOpacity="0.2"
            stroke="#0EA5E9"
            strokeWidth="1.8"
          />
          {/* Saturn bobbing */}
          <motion.g
            animate={{ y: active ? [0, -8, 0] : [0, -3, 0], rotate: active ? -8 : -4 }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
            style={{ originX: '160px', originY: '84px' }}
          >
            <circle cx="160" cy="84" r="24" fill="#FDE68A" stroke="currentColor" strokeWidth="2" />
            <ellipse
              cx="160"
              cy="84"
              rx="48"
              ry="11"
              fill="none"
              stroke={accentColor}
              strokeWidth="2.4"
            />
          </motion.g>
          <HotspotPin
            cx="228"
            cy="64"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? 'ρ = 0.687 < H₂O (1.0)' : 'ρ = 0.687 g/cm³'}
            align="left"
          />
        </g>
      );

    case 'space-09':
      // Mars blue sunset Mie scattering
      return (
        <g>
          <path d="M 30 136 Q 160 122 290 136" stroke="#D97706" strokeWidth="2.2" fill="none" />
          <motion.circle
            cx="160"
            cy={active ? 116 : 96}
            r="20"
            fill={active ? '#38BDF8' : '#BAE6FD'}
            fillOpacity="0.45"
            stroke="#0284C7"
            strokeWidth="2"
            transition={{ type: 'spring', stiffness: 180 }}
          />
          {/* Sun rays */}
          {[-28, -14, 0, 14, 28].map((dx, i) => (
            <line
              key={i}
              x1={160 + dx}
              y1="66"
              x2={160 + dx * 1.8}
              y2="42"
              stroke={i % 2 === 0 ? '#0284C7' : '#D97706'}
              strokeWidth="1.6"
              strokeDasharray={i % 2 === 0 ? undefined : '3 3'}
            />
          ))}
          <HotspotPin
            cx="160"
            cy="52"
            accentColor="#0284C7"
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'MİE SAÇILMASI: MAVİ' : 'MIE SCATTER: BLUE') : 'MARS Fe₂O₃'}
            align="top"
          />
          <DimLine
            x1="80"
            y1="154"
            x2="240"
            y2="154"
            label={isTr ? 'GÜN BATIMI ~MAVİ HALO' : 'BLUE HORIZON HALO'}
            color="#0284C7"
          />
        </g>
      );

    case 'space-10':
      // Voyager 1 24 Billion km telemetry
      return (
        <g>
          {/* Earth dish left */}
          <path
            d="M 46 122 A 22 22 0 0 1 78 90"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <circle
            cx="52"
            cy="128"
            r="10"
            fill="#3B82F6"
            fillOpacity="0.25"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          {/* Voyager probe right */}
          <g transform="translate(232, 60)">
            <ellipse
              cx="22"
              cy="22"
              rx="18"
              ry="10"
              fill="none"
              stroke={accentColor}
              strokeWidth="2"
              transform="rotate(-30 22 22)"
            />
            <line x1="22" y1="22" x2="48" y2="42" stroke="currentColor" strokeWidth="1.6" />
            <line x1="22" y1="22" x2="-4" y2="36" stroke="currentColor" strokeWidth="1.6" />
          </g>
          {/* Radio waves */}
          {[0, 1, 2].map((w) => (
            <motion.path
              key={w}
              d={`M ${100 + w * 32} ${104 - w * 8} Q ${112 + w * 32} ${86 - w * 8} ${102 + w * 32} ${70 - w * 8}`}
              fill="none"
              stroke={accentColor}
              strokeWidth="2"
              animate={
                shouldAnimate ? { opacity: active ? [0.2, 1, 0.2] : [0.4, 0.9, 0.4] } : undefined
              }
              transition={{ duration: 1.4, repeat: Infinity, delay: w * 0.25 }}
            />
          ))}
          <DimLine
            x1="56"
            y1="154"
            x2="256"
            y2="154"
            label={
              active
                ? isTr
                  ? '22+ SAAT IŞIK HIZI SİNYALİ'
                  : '22+ HRS AT LIGHT SPEED'
                : '24,000,000,000+ KM'
            }
            color={accentColor}
          />
        </g>
      );

    case 'nature-01':
      // Antarctic Icefish: 1 oversized heart pumping transparent, hemoglobin-free blood
      return (
        <g>
          {/* Translucent icefish body silhouette */}
          <InkPath
            d="M 66 88 Q 112 58 172 68 L 204 52 L 194 74 L 222 86 L 194 98 L 204 120 L 172 104 Q 112 114 66 88 Z"
            stroke="currentColor"
            fill="#E0F2FE"
            fillOpacity={0.35}
            shouldAnimate={shouldAnimate}
          />
          {/* 1 Oversized pulsating heart + clear plasma vessel */}
          <motion.circle
            cx="116"
            cy="88"
            r={active ? 13 : 10}
            fill="#0EA5E9"
            fillOpacity="0.45"
            stroke="#0284C7"
            strokeWidth="2"
            animate={shouldAnimate ? { scale: active ? [1, 1.25, 1] : [1, 1.12, 1] } : undefined}
            transition={{ duration: 0.9, repeat: Infinity }}
            style={{ originX: '116px', originY: '88px' }}
          />
          <text
            x="116"
            y="91"
            textAnchor="middle"
            fontSize="8"
            fontWeight="900"
            fill="currentColor"
          >
            1×♥
          </text>
          <HotspotPin
            cx="210"
            cy="64"
            accentColor="#0284C7"
            active={active}
            shouldAnimate={shouldAnimate}
            label={
              active
                ? isTr
                  ? '0 HEMOGLOBİN • ŞEFFAF KAN'
                  : '0 HEMOGLOBIN • CLEAR BLOOD'
                : '1× ♥ OVERSIZED'
            }
            align="left"
          />
          <DimLine
            x1="66"
            y1="146"
            x2="236"
            y2="146"
            label={isTr ? 'ANTARKTİKA (-1.8°C PLAZMA O₂)' : 'ANTARCTIC (-1.8°C PLASMA O₂)'}
            color="#0284C7"
          />
        </g>
      );

    case 'nature-02':
      // Wood Wide Web forest tree roots mycorrhizal signals
      return (
        <g>
          {/* Two trees */}
          <path
            d="M 96 110 L 96 72 M 96 74 L 74 52 L 118 52 Z"
            stroke="currentColor"
            strokeWidth="2"
            fill={accentColor}
            fillOpacity="0.2"
          />
          <path
            d="M 224 110 L 224 64 M 224 68 L 198 42 L 250 42 Z"
            stroke="currentColor"
            strokeWidth="2"
            fill={accentColor}
            fillOpacity="0.2"
          />
          {/* Soil horizon */}
          <line x1="36" y1="110" x2="284" y2="110" stroke="currentColor" strokeWidth="1.6" />
          {/* Underground fungal hyphae */}
          <InkPath
            d="M 96 110 C 110 144 148 134 160 132 C 178 130 208 144 224 110"
            stroke="#F59E0B"
            strokeWidth="2.2"
            dash="4 3"
            shouldAnimate={shouldAnimate}
          />
          <motion.circle
            cx="110"
            cy="130"
            r="4"
            fill="#10B981"
            animate={shouldAnimate ? { cx: [100, 160, 220], cy: [116, 132, 116] } : undefined}
            transition={{ duration: active ? 1.4 : 2.6, repeat: Infinity, ease: 'easeInOut' }}
          />
          <DimLine
            x1="96"
            y1="156"
            x2="224"
            y2="156"
            label={
              active
                ? isTr
                  ? 'KARBON & UYARI TRANSFERİ'
                  : 'CARBON & WARNING SIGNAL'
                : 'WOOD WIDE WEB'
            }
            color="#059669"
          />
        </g>
      );

    case 'nature-03':
      // Greenland shark eye lens radiocarbon age (~400 years)
      return (
        <g>
          {/* Shark eye orbital lens cross-section */}
          <ellipse
            cx="146"
            cy="86"
            rx="46"
            ry="26"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <motion.circle
            cx="146"
            cy="86"
            r={active ? 17 : 13}
            fill={accentColor}
            fillOpacity="0.28"
            stroke={accentColor}
            strokeWidth="2"
            animate={shouldAnimate ? { scale: active ? [1, 1.12, 1] : [1, 1.04, 1] } : undefined}
            transition={{ duration: 1.5, repeat: Infinity }}
          />
          <circle cx="146" cy="86" r="5" fill="#F59E0B" />
          <HotspotPin
            cx="210"
            cy="68"
            accentColor="#F59E0B"
            active={active}
            shouldAnimate={shouldAnimate}
            label={
              active
                ? isTr
                  ? '¹⁴C ÇEKİRDEK • ≈400 YIL'
                  : '¹⁴C LENS CORE • ≈400 YRS'
                : 'INERT PROTEIN'
            }
            align="left"
          />
          <DimLine
            x1="76"
            y1="146"
            x2="244"
            y2="146"
            label={
              active
                ? isTr
                  ? 'DOĞUMDAN BERİ YENİLENMEZ'
                  : 'UNCHANGED SINCE BIRTH'
                : '392 ± 120 YEARS'
            }
            color={accentColor}
          />
        </g>
      );

    case 'nature-04':
      // Honeybee recognizing human face mosaic
      return (
        <g>
          {/* Bee sketch left */}
          <ellipse
            cx="86"
            cy="88"
            rx="22"
            ry="14"
            fill="#FBBF24"
            fillOpacity="0.3"
            stroke="currentColor"
            strokeWidth="2"
          />
          <line x1="80" y1="75" x2="80" y2="101" stroke="currentColor" strokeWidth="2" />
          <line x1="92" y1="75" x2="92" y2="101" stroke="currentColor" strokeWidth="2" />
          <ellipse
            cx="88"
            cy="68"
            rx="10"
            ry="7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          {/* Scan beam */}
          <line
            x1="112"
            y1="88"
            x2="188"
            y2="62"
            stroke={accentColor}
            strokeDasharray="4 3"
            strokeWidth="1.5"
          />
          <line
            x1="112"
            y1="88"
            x2="188"
            y2="114"
            stroke={accentColor}
            strokeDasharray="4 3"
            strokeWidth="1.5"
          />
          {/* Face landmark sketch grid right */}
          <circle cx="222" cy="88" r="28" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="212" cy="80" r="3" fill={accentColor} />
          <circle cx="232" cy="80" r="3" fill={accentColor} />
          <path d="M 212 98 Q 222 106 232 98" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <HotspotPin
            cx="222"
            cy="52"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'EŞLEŞTİRME: %90+' : 'MATCH: 90%+') : 'FACE PATTERN'}
            align="left"
          />
        </g>
      );

    case 'nature-05':
      // Alpine swift 200-day non-stop aerial migration flight
      return (
        <g>
          {/* Sweeping wing silhouette gliding continuously */}
          <motion.g
            animate={shouldAnimate ? { y: active ? [0, -8, 0] : [0, -4, 0] } : undefined}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
          >
            <InkPath
              d="M 52 94 Q 112 52 160 80 Q 208 52 268 94 Q 214 78 160 92 Q 106 78 52 94 Z"
              stroke="currentColor"
              fill={accentColor}
              fillOpacity={0.3}
              shouldAnimate={shouldAnimate}
            />
          </motion.g>
          {/* Ground line with "0 landings" gap */}
          <line
            x1="40"
            y1="134"
            x2="280"
            y2="134"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeDasharray="4 4"
          />
          <HotspotPin
            cx="210"
            cy="64"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={
              active
                ? isTr
                  ? '0 İNİŞ • 200 GÜN UÇUŞ'
                  : '0 LANDINGS • 200 DAYS'
                : 'NON-STOP FLIGHT'
            }
            align="left"
          />
          <DimLine
            x1="64"
            y1="154"
            x2="256"
            y2="154"
            label={
              active ? (isTr ? 'HAVADA UYUR & AVLANIR' : 'SLEEPS & HUNTS MID-AIR') : 'ALPINE SWIFT'
            }
            color={accentColor}
          />
        </g>
      );

    case 'nature-06':
      // Koala fingerprint whorls vs human
      return (
        <g>
          {[96, 224].map((cx, side) => (
            <g key={cx}>
              {[12, 20, 28, 36].map((r, i) => (
                <motion.circle
                  key={r}
                  cx={cx}
                  cy="86"
                  r={r}
                  fill="none"
                  stroke={side === 0 ? accentColor : 'currentColor'}
                  strokeWidth="1.6"
                  strokeDasharray={`${8 + i * 3} 4`}
                  animate={shouldAnimate && active ? { rotate: side === 0 ? 15 : -15 } : undefined}
                  transition={{ duration: 1.5, repeat: Infinity, repeatType: 'reverse' }}
                  style={{ originX: `${cx}px`, originY: '86px' }}
                />
              ))}
              <text
                x={cx}
                y="136"
                textAnchor="middle"
                fontSize="9"
                fontWeight="800"
                fill="currentColor"
              >
                {side === 0 ? 'KOALA' : isTr ? 'İNSAN / HUMAN' : 'HUMAN'}
              </text>
            </g>
          ))}
          <text
            x="160"
            y="90"
            textAnchor="middle"
            fontSize="14"
            fontWeight="900"
            fill={accentColor}
          >
            ≈
          </text>
          <DimLine
            x1="96"
            y1="154"
            x2="224"
            y2="154"
            label={active ? (isTr ? 'MİKROSKOPİK EŞLEŞME' : 'MICROSCOPIC MATCH') : 'LOOP / WHORL'}
            color={accentColor}
          />
        </g>
      );

    case 'nature-07':
      // Dolphin signature whistle acoustics
      return (
        <g>
          <InkPath
            d="M 52 94 Q 94 56 146 72 Q 168 58 176 74 Q 204 82 222 72 L 210 92 L 224 106 Q 178 96 142 104 Q 92 112 52 94 Z"
            stroke="currentColor"
            fill={accentColor}
            shouldAnimate={shouldAnimate}
          />
          <motion.path
            d="M 176 48 Q 202 36 226 50 T 274 44"
            fill="none"
            stroke={accentColor}
            strokeWidth="2.2"
            animate={shouldAnimate ? { pathLength: [0.2, 1, 0.2] } : undefined}
            transition={{ duration: active ? 1.1 : 2.2, repeat: Infinity }}
          />
          <HotspotPin
            cx="210"
            cy="54"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? (isTr ? 'ÖZEL İSİM ISLIĞI' : 'SIGNATURE WHISTLE') : '8–20 kHz ID'}
            align="top"
          />
        </g>
      );

    case 'nature-08':
      // Sea otters holding paws in current
      return (
        <g>
          <path
            d="M 32 118 Q 96 106 160 118 Q 224 130 288 118"
            stroke="#0EA5E9"
            strokeWidth="2"
            fill="none"
          />
          <ellipse
            cx="112"
            cy="90"
            rx="34"
            ry="18"
            fill={accentColor}
            fillOpacity="0.2"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <ellipse
            cx="208"
            cy="90"
            rx="34"
            ry="18"
            fill={accentColor}
            fillOpacity="0.2"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <motion.path
            d="M 142 94 Q 160 80 178 94"
            stroke="#F43F5E"
            strokeWidth="3"
            fill="none"
            animate={{ scale: active ? 1.15 : 1 }}
            style={{ originX: '160px', originY: '88px' }}
          />
          <DimLine
            x1="112"
            y1="148"
            x2="208"
            y2="148"
            label={active ? (isTr ? 'EL ELE KENETLENME' : 'PAW-LOCK VECTOR') : 'KELP RAFT'}
            color="#0284C7"
          />
        </g>
      );

    case 'nature-09':
      // Giant Armillaria underground fungus (9.6 km2)
      return (
        <g>
          <rect
            x="64"
            y="42"
            width="192"
            height="92"
            rx="12"
            fill={accentColor}
            fillOpacity="0.1"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeDasharray="5 3"
          />
          <InkPath
            d="M 88 92 Q 124 62 162 84 Q 204 58 232 96 Q 198 118 156 108 Q 112 122 88 92 Z"
            stroke={accentColor}
            fill={accentColor}
            shouldAnimate={shouldAnimate}
          />
          <HotspotPin
            cx="162"
            cy="84"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? '9.6 km² (1,665 SAHA)' : 'ARMILLARIA OSTOYAE'}
            align="top"
          />
          <DimLine
            x1="64"
            y1="152"
            x2="256"
            y2="152"
            label={isTr ? 'TEK MİSELYUM ORGANİZMASI' : 'SINGLE MYCELIUM NETWORK'}
            color={accentColor}
          />
        </g>
      );

    case 'nature-10':
      // Saguaro cactus accordion pleats water expansion
      return (
        <g>
          <motion.g
            animate={{ scaleX: active ? 1.24 : 1 }}
            transition={{ type: 'spring', stiffness: 180 }}
            style={{ originX: '160px', originY: '100px' }}
          >
            <rect
              x="140"
              y="42"
              width="40"
              height="106"
              rx="18"
              fill="#10B981"
              fillOpacity="0.22"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M 140 88 L 114 88 L 114 64"
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 180 96 L 206 96 L 206 72"
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {[152, 160, 168].map((px) => (
              <line
                key={px}
                x1={px}
                y1="48"
                x2={px}
                y2="144"
                stroke="#059669"
                strokeWidth="1.2"
                strokeDasharray="4 2"
              />
            ))}
          </motion.g>
          <DimLine
            x1="110"
            y1="158"
            x2="210"
            y2="158"
            label={
              active
                ? isTr
                  ? 'SU DOLU (+5,000 LİTRE)'
                  : 'EXPANDED (+5,000 L)'
                : isTr
                  ? 'AKORDEON KIVRIMLAR'
                  : 'ACCORDION PLEATS'
            }
            color="#059669"
          />
        </g>
      );

    case 'sketch-olympus-mons':
      // Olympus Mons (21.9 km) vs Mount Everest (8.8 km)
      return (
        <g>
          {/* Everest */}
          <polygon
            points="58,136 92,98 126,136"
            fill="#94A3B8"
            fillOpacity="0.25"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <text
            x="92"
            y="148"
            textAnchor="middle"
            fontSize="8"
            fontWeight="800"
            fill="currentColor"
          >
            EVEREST 8.8 km
          </text>
          {/* Olympus Mons Shield Volcano */}
          <motion.polygon
            points="132,136 196,42 264,136"
            fill={accentColor}
            fillOpacity={active ? 0.34 : 0.2}
            stroke={accentColor}
            strokeWidth="2.2"
            animate={{ scaleY: active ? 1.06 : 1 }}
            style={{ originX: '198px', originY: '136px' }}
          />
          <ellipse
            cx="196"
            cy="43"
            rx="10"
            ry="3.5"
            fill="#F43F5E"
            fillOpacity="0.45"
            stroke="#F43F5E"
            strokeWidth="1.4"
          />
          <HotspotPin
            cx="196"
            cy="42"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={active ? 'OLYMPUS MONS • 21.9 KM (~2.5×)' : 'MARS SHIELD VOLCANO'}
            align="left"
          />
        </g>
      );

    case 'sketch-iss':
      // ISS orbital loop (~90 min orbit, 16 sunrises/day)
      return (
        <g>
          <circle
            cx="160"
            cy="88"
            r="32"
            fill="#0EA5E9"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="2"
          />
          <ellipse
            cx="160"
            cy="88"
            rx="84"
            ry="38"
            fill="none"
            stroke={accentColor}
            strokeDasharray="5 4"
            strokeWidth="1.5"
          />
          <motion.g
            animate={shouldAnimate ? { rotate: 360 } : undefined}
            transition={{ duration: active ? 4 : 8, repeat: Infinity, ease: 'linear' }}
            style={{ originX: '160px', originY: '88px' }}
          >
            <rect
              x="234"
              y="82"
              width="20"
              height="12"
              rx="2"
              fill={accentColor}
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <line x1="238" y1="74" x2="238" y2="102" stroke="#38BDF8" strokeWidth="3" />
            <line x1="250" y1="74" x2="250" y2="102" stroke="#38BDF8" strokeWidth="3" />
          </motion.g>
          <DimLine
            x1="76"
            y1="148"
            x2="244"
            y2="148"
            label={
              active
                ? isTr
                  ? '27,600 KM/S • GÜNDE 16 GÜNDOĞUMU'
                  : '27,600 KM/H • 16 SUNRISES/DAY'
                : '408 KM ORBIT'
            }
            color={accentColor}
          />
        </g>
      );

    case 'sketch-blackhole':
      // Accretion disk & event horizon
      return (
        <g>
          <ellipse
            cx="160"
            cy="88"
            rx="86"
            ry="20"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="2.4"
            strokeOpacity="0.65"
          />
          <motion.ellipse
            cx="160"
            cy="88"
            rx="62"
            ry="14"
            fill="none"
            stroke={accentColor}
            strokeWidth="2"
            strokeDasharray="6 4"
            animate={shouldAnimate ? { rotate: 360 } : undefined}
            transition={{ duration: active ? 2.5 : 6, repeat: Infinity, ease: 'linear' }}
            style={{ originX: '160px', originY: '88px' }}
          />
          <circle
            cx="160"
            cy="88"
            r={active ? 28 : 24}
            fill="#0F172A"
            stroke="#F59E0B"
            strokeWidth="2"
          />
          <DimLine
            x1="88"
            y1="148"
            x2="232"
            y2="148"
            label={active ? (isTr ? 'OLAY UFKU & YIĞILMA DİSKİ' : 'EVENT HORIZON') : 'GRAVITY WELL'}
            color={accentColor}
          />
        </g>
      );

    case 'sketch-orbit':
      // Generic planetary orbit mechanics
      return (
        <g>
          <ellipse
            cx="160"
            cy="88"
            rx="88"
            ry="40"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeDasharray="5 3"
            strokeWidth="1.5"
          />
          <circle
            cx="130"
            cy="88"
            r="14"
            fill="#F59E0B"
            fillOpacity="0.28"
            stroke="#F59E0B"
            strokeWidth="2"
          />
          <motion.circle
            cx="248"
            cy="88"
            r="10"
            fill={accentColor}
            stroke="currentColor"
            strokeWidth="1.6"
            animate={shouldAnimate ? { rotate: 360 } : undefined}
            transition={{ duration: active ? 4 : 8, repeat: Infinity, ease: 'linear' }}
            style={{ originX: '160px', originY: '88px' }}
          />
          <DimLine
            x1="72"
            y1="148"
            x2="248"
            y2="148"
            label={
              active ? (isTr ? 'KEPLER YÖRÜNGE MEKANİĞİ' : 'ORBITAL MECHANICS') : 'KEPLER ELLIPSE'
            }
            color={accentColor}
          />
        </g>
      );

    case 'sketch-tardigrade':
      // Tardigrade cryptobiosis tun state in vacuum/radiation
      return (
        <g>
          <motion.g
            animate={{ scale: active ? 0.86 : 1 }}
            transition={{ type: 'spring' }}
            style={{ originX: '160px', originY: '86px' }}
          >
            <ellipse
              cx="160"
              cy="86"
              rx="46"
              ry="26"
              fill={accentColor}
              fillOpacity="0.24"
              stroke="currentColor"
              strokeWidth="2.2"
            />
            {[128, 148, 170, 190].map((lx) => (
              <g key={lx}>
                <line
                  x1={lx}
                  y1="108"
                  x2={lx - 4}
                  y2="122"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <line
                  x1={lx}
                  y1="64"
                  x2={lx - 2}
                  y2="56"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </g>
            ))}
            <circle cx="204" cy="86" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </motion.g>
          <HotspotPin
            cx="160"
            cy="56"
            accentColor={accentColor}
            active={active}
            shouldAnimate={shouldAnimate}
            label={
              active
                ? isTr
                  ? 'KRİPTOBİYOTİK TUN MODU'
                  : 'CRYPTOBIOTIC TUN STATE'
                : 'TARDIGRADA (~0.5 MM)'
            }
            align="top"
          />
          <DimLine
            x1="88"
            y1="148"
            x2="232"
            y2="148"
            label={active ? '-272 °C • +150 °C • UZAY VAKUMU' : 'EXTREMOPHILE'}
            color={accentColor}
          />
        </g>
      );

    case 'sketch-whale':
      // Blue whale heart size (180 kg) & slow dive bradycardia (2 bpm)
      return (
        <g>
          <InkPath
            d="M 52 94 Q 108 54 176 74 Q 214 82 248 64 L 242 88 L 264 96 Q 210 104 166 112 Q 104 122 52 94 Z"
            stroke="currentColor"
            fill={accentColor}
            shouldAnimate={shouldAnimate}
          />
          <motion.circle
            cx="134"
            cy="88"
            r="14"
            fill="#F43F5E"
            fillOpacity="0.32"
            stroke="#F43F5E"
            strokeWidth="2"
            animate={shouldAnimate ? { scale: active ? [1, 1.25, 1] : [1, 1.1, 1] } : undefined}
            transition={{ duration: active ? 2.4 : 1.5, repeat: Infinity }}
            style={{ originX: '134px', originY: '88px' }}
          />
          <HotspotPin
            cx="134"
            cy="68"
            accentColor="#F43F5E"
            active={active}
            shouldAnimate={shouldAnimate}
            label={
              active ? (isTr ? '180 KG KALP • 2 ATIM/DK' : '180 KG HEART • 2 BPM') : 'BALAENOPTERA'
            }
            align="top"
          />
        </g>
      );

    case 'sketch-jellyfish':
      // Turritopsis dohrnii transdifferentiation cycle
      return (
        <g>
          <motion.path
            d="M 122 86 Q 160 44 198 86 Q 160 94 122 86 Z"
            fill={accentColor}
            fillOpacity="0.28"
            stroke="currentColor"
            strokeWidth="2"
            animate={shouldAnimate ? { y: active ? [0, -8, 0] : [0, -3, 0] } : undefined}
            transition={{ duration: 2, repeat: Infinity }}
          />
          {[138, 152, 168, 182].map((tx) => (
            <path
              key={tx}
              d={`M ${tx} 88 Q ${tx - 6} 108 ${tx + 4} 128`}
              fill="none"
              stroke={accentColor}
              strokeWidth="1.6"
            />
          ))}
          <DimLine
            x1="94"
            y1="148"
            x2="226"
            y2="148"
            label={
              active
                ? isTr
                  ? 'MEDÜZ ↺ POLİP GERİ DÖNÜŞÜM'
                  : 'MEDUSA ↺ POLYP RESET'
                : 'TRANSDIFFERENTIATION'
            }
            color={accentColor}
          />
        </g>
      );

    case 'neutral-space':
      // Neutral animated cosmos icon scene (never reuses another fact's specific diagram)
      return (
        <g>
          <motion.circle
            cx="160"
            cy="86"
            r="34"
            fill={accentColor}
            fillOpacity="0.16"
            stroke={accentColor}
            strokeWidth="2"
            animate={shouldAnimate ? { scale: active ? [1, 1.1, 1] : [1, 1.04, 1] } : undefined}
            transition={{ duration: 3, repeat: Infinity }}
            style={{ originX: '160px', originY: '86px' }}
          />
          <ellipse
            cx="160"
            cy="86"
            rx="64"
            ry="18"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.6"
            transform="rotate(-18 160 86)"
          />
          <circle cx="96" cy="52" r="2.5" fill="#F59E0B" />
          <circle cx="228" cy="48" r="2.2" fill={accentColor} />
          <circle cx="236" cy="122" r="2" fill="currentColor" opacity="0.5" />
          <DimLine
            x1="88"
            y1="148"
            x2="232"
            y2="148"
            label={isTr ? 'KOZMOS & ASTROFİZİK' : 'COSMOS & ASTROPHYSICS'}
            color={accentColor}
          />
        </g>
      );

    case 'neutral-nature':
    default:
      // Neutral animated botanical/ecology icon scene
      return (
        <g>
          <motion.path
            d="M 160 128 C 122 114 114 68 160 44 C 206 68 198 114 160 128 Z"
            fill="#10B981"
            fillOpacity="0.24"
            stroke="currentColor"
            strokeWidth="2"
            animate={shouldAnimate ? { scale: active ? [1, 1.08, 1] : [1, 1.03, 1] } : undefined}
            transition={{ duration: 3, repeat: Infinity }}
            style={{ originX: '160px', originY: '86px' }}
          />
          <line x1="160" y1="54" x2="160" y2="136" stroke="#059669" strokeWidth="2" />
          <path d="M 160 86 L 140 72 M 160 100 L 180 86" stroke="#059669" strokeWidth="1.6" />
          <DimLine
            x1="88"
            y1="150"
            x2="232"
            y2="150"
            label={isTr ? 'DOĞA & EKOSİSTEMLER' : 'NATURE & ECOLOGY'}
            color={accentColor}
          />
        </g>
      );
  }
}
