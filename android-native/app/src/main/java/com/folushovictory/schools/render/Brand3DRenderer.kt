package com.folushovictory.schools.render

import android.content.Context
import kotlin.math.cos
import kotlin.math.sin
import org.rajawali3d.Object3D
import org.rajawali3d.lights.DirectionalLight
import org.rajawali3d.materials.Material
import org.rajawali3d.primitives.Cube
import org.rajawali3d.primitives.Sphere
import org.rajawali3d.renderer.Renderer

/**
 * A lightweight Rajawali scene that draws a slowly rotating school emblem: a
 * sky-blue core cube orbited by gold/blue spheres. This is the native Android
 * counterpart to the three.js layer used on the web frontend.
 */
class Brand3DRenderer(context: Context) : Renderer(context) {

    private val emblem = Object3D()
    private var angle = 0.0

    override fun initScene() {
        val light = DirectionalLight(1.0, 1.0, -1.0).apply { power = 1.4 }
        currentScene.addLight(light)

        currentCamera.setPosition(0.0, 0.0, 8.0)

        val core = Cube(2.0f).apply {
            material = Material().apply { color = 0xFF0284C7.toInt() }
        }
        emblem.addChild(core)

        val accentColors = intArrayOf(
            0xFFD97706.toInt(),
            0xFF38BDF8.toInt(),
            0xFFF59E0B.toInt(),
            0xFF0369A1.toInt()
        )
        accentColors.forEachIndexed { index, accentColor ->
            val radians = (Math.PI * 2 * index) / accentColors.size
            val orb = Sphere(0.32f, 16, 16).apply {
                material = Material().apply { color = accentColor }
                setPosition(2.0 * cos(radians), 0.0, 2.0 * sin(radians))
            }
            emblem.addChild(orb)
        }

        emblem.setPosition(0.0, 0.0, 0.0)
        emblem.setRotX(0.35)
        currentScene.addChild(emblem)
    }

    override fun onRender(elapsedRealtime: Long, deltaTime: Double) {
        angle += 35.0 * deltaTime
        emblem.setRotY(angle)
        super.onRender(elapsedRealtime, deltaTime)
    }
}
