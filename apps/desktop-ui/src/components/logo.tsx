/* eslint-disable @next/next/no-img-element -- offline desktop app: the assets
   are local PNGs in public/, so there is no image optimizer to route them
   through. The rule leaves with the Next presets. */
import React from 'react';

interface LogoProps {
    size?: number;
    className?: string;
    showText?: boolean;
}

export function Logo({ size = 32, className = '', showText = true }: LogoProps) {
    return (
        <div className={`flex items-center space-x-3 ${className}`}>
            <div className="relative flex items-center justify-center">
                <img
                    src="/logo-dark.png"
                    alt="Logo"
                    width={size}
                    height={size}
                    className="dark:hidden object-contain"
                />
                <img
                    src="/logo-light.png"
                    alt="Logo"
                    width={size}
                    height={size}
                    className="hidden dark:block object-contain"
                />
            </div>
            {showText && (
                <div className="relative h-8 w-32 hidden sm:flex items-center">
                    <div className="relative h-8 w-24">
                        {/* `absolute inset-0 h-full w-full` reproduces what
                            next/image's `fill` applied inline. */}
                        <img
                            src="/logo-text-light.png"
                            alt="MyDevTools"
                            className="absolute inset-0 h-full w-full dark:hidden object-contain"
                        />
                        <img
                            src="/logo-text-dark.png"
                            alt="MyDevTools"
                            className="absolute inset-0 hidden h-full w-full dark:block object-contain"
                        />
                    </div>
                </div>
            )}
        </div>
    );
}
