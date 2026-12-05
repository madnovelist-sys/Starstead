"""Render a character the way Starstead draws it, for review outside the game.

Paints every material in the game's three flat cel tones, adds plum-brown ink lines
with Freestyle, and renders a contact sheet: front, three-quarter, side and back,
two face close-ups, and the figure at the size it appears in play.

    Blender --background FILE.blend --python lookdev.py -- OUT.png [--only NAME,NAME]

The character should stand on the floor at the origin, facing -Y, with +Z up.
"""
import math
import sys

import bpy
import numpy as np
from mathutils import Vector

INK = (0x2E / 255, 0x1F / 255, 0x26 / 255)
PAPER = (0xEF / 255, 0xE6 / 255, 0xD2 / 255)
# The game's cel ramp: core shadow, half-tone and full light (ink.js celGradient).
TONES = (86 / 255, 168 / 255, 1.0)
PITCH = 0.6  # the game camera's angle above the ground, in radians


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def base_colour(material):
    """The colour a material was painted with, from its Principled BSDF or viewport colour."""
    if material and material.use_nodes:
        for node in material.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                return tuple(node.inputs["Base Color"].default_value)
            if node.type == "EMISSION" and node.label == "cel":
                return tuple(node.inputs["Color"].default_value)
    if material:
        return tuple(material.diffuse_color)
    return (0.8, 0.8, 0.8, 1.0)


def cel_material(name, colour):
    """A material lit in three hard steps, like the game's CelMaterial."""
    m = bpy.data.materials.new(f"{name} (cel)")
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    diffuse = nodes.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = (1, 1, 1, 1)
    to_rgb = nodes.new("ShaderNodeShaderToRGB")
    bw = nodes.new("ShaderNodeRGBToBW")
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    stops = ramp.color_ramp.elements
    # three.js toon shading puts the half-tone across the terminator and lights most of
    # the sunny side fully, so: away from the sun dark, grazing half-tone, the rest full
    stops[0].position, stops[1].position = 0.0, 0.02
    stops.new(0.3)
    for stop, tone in zip(stops, TONES):
        v = srgb_to_linear(tone)
        stop.color = (v, v, v, 1)
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    colour_a = next(i for i in mix.inputs if i.name == "A" and i.type == "RGBA")
    colour_b = next(i for i in mix.inputs if i.name == "B" and i.type == "RGBA")
    colour_out = next(o for o in mix.outputs if o.type == "RGBA")
    colour_a.default_value = colour
    emit = nodes.new("ShaderNodeEmission")
    emit.label = "cel"
    emit.inputs["Color"].default_value = colour
    links.new(diffuse.outputs["BSDF"], to_rgb.inputs["Shader"])
    links.new(to_rgb.outputs["Color"], bw.inputs["Color"])
    links.new(bw.outputs["Val"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], colour_b)
    links.new(colour_out, emit.inputs["Color"])
    links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return m


def paint_cel(objects):
    made = {}
    for obj in objects:
        if obj.type != "MESH":
            continue
        if not obj.material_slots:
            obj.data.materials.append(None)
        for slot in obj.material_slots:
            key = slot.material.name if slot.material else "_none"
            if key not in made:
                made[key] = cel_material(key, base_colour(slot.material))
            slot.material = made[key]


def setup_world(scene):
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    world = scene.world or bpy.data.worlds.new("Paper")
    scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    nodes.clear()
    # paper behind the figure, but no light from it: only the sun shades the cel ramp
    paper = nodes.new("ShaderNodeBackground")
    paper.inputs["Color"].default_value = (*[srgb_to_linear(c) for c in PAPER], 1)
    dark = nodes.new("ShaderNodeBackground")
    dark.inputs["Color"].default_value = (0, 0, 0, 1)
    path = nodes.new("ShaderNodeLightPath")
    pick = nodes.new("ShaderNodeMixShader")
    out = nodes.new("ShaderNodeOutputWorld")
    links.new(path.outputs["Is Camera Ray"], pick.inputs["Fac"])
    links.new(dark.outputs["Background"], pick.inputs[1])
    links.new(paper.outputs["Background"], pick.inputs[2])
    links.new(pick.outputs["Shader"], out.inputs["Surface"])
    # one warm sun from the camera's upper left, as in the game, and no ambient light
    for obj in [o for o in scene.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(obj)
    sun = bpy.data.objects.new("Look sun", bpy.data.lights.new("Look sun", "SUN"))
    sun.data.energy = 3.2
    sun.data.color = (1.0, 0.95, 0.86)
    sun.rotation_euler = (math.radians(48), 0, math.radians(-38))
    scene.collection.objects.link(sun)
    # Freestyle ink: a heavy silhouette and lighter folds and creases
    scene.render.use_freestyle = True
    scene.render.line_thickness_mode = "RELATIVE"
    layer = scene.view_layers[0]
    layer.use_freestyle = True
    settings = layer.freestyle_settings
    settings.crease_angle = math.radians(128)
    for ls in list(settings.linesets):
        settings.linesets.remove(ls)
    ls = settings.linesets.new("Ink")
    ls.select_by_visibility = True
    ls.visibility = "VISIBLE"
    ls.select_silhouette = ls.select_border = ls.select_crease = True
    ls.select_contour = ls.select_external_contour = True
    style = ls.linestyle
    style.color = tuple(srgb_to_linear(c) for c in INK)
    style.thickness = 1.6
    style.chaining = "PLAIN"


def character_bounds(objects):
    lo = Vector((1e9, 1e9, 1e9))
    hi = -lo
    for obj in objects:
        if obj.type != "MESH" or obj.hide_render:
            continue
        for corner in obj.bound_box:
            p = obj.matrix_world @ Vector(corner)
            lo = Vector(map(min, lo, p))
            hi = Vector(map(max, hi, p))
    return lo, hi


def camera(scene, name, yaw, pitch, target, ortho_scale):
    cam = bpy.data.objects.get(name) or bpy.data.objects.new(name, bpy.data.cameras.new(name))
    if cam.name not in scene.collection.objects:
        scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = ortho_scale
    cam.data.clip_end = 1000
    # yaw 0 looks at the character's face (the character faces -Y)
    d = 50
    direction = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = target + direction * d
    cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    return cam


def light_from(scene, yaw):
    """Keep the sun over the viewer's left shoulder, so every view is lit like the game's front view."""
    sun = scene.objects["Look sun"]
    sun.rotation_euler = (math.radians(50), 0, yaw - math.radians(38))


def render(scene, cam, path, w, h, line=1.6):
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    scene.view_layers[0].freestyle_settings.linesets[0].linestyle.thickness = line
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(img)
    return px


def contact_sheet(out, only=None):
    scene = bpy.context.scene
    objects = [o for o in scene.objects if o.type == "MESH" and o.visible_get()]
    if only:
        objects = [o for o in objects if any(o.name.startswith(n) for n in only)]
        for o in scene.objects:
            if o.type == "MESH" and o not in objects:
                o.hide_render = True
    for o in scene.objects:
        if o.type == "MESH" and o.name.lower() in ("ground", "floor", "backdrop"):
            o.hide_render = True
    objects = [o for o in objects if not o.hide_render]
    paint_cel(objects)
    setup_world(scene)
    lo, hi = character_bounds(objects)
    height = hi.z - lo.z
    mid = (lo + hi) / 2
    body = Vector((mid.x, mid.y, lo.z + height * 0.5))
    head = Vector((mid.x, mid.y, lo.z + height * 0.9))
    tmp = out.rsplit(".", 1)[0]
    W, H = 360, 640
    tiles = []
    for i, (label, yaw) in enumerate((("front", 0), ("three-quarter", math.radians(35)), ("side", math.radians(90)), ("back", math.radians(180)))):
        cam = camera(scene, f"Look {label}", yaw, 0.05, body, height * 1.12)
        light_from(scene, yaw)
        tiles.append(render(scene, cam, f"{tmp}-{label}.png", W, H))
    faces = []
    for label, yaw in (("face", 0), ("face three-quarter", math.radians(35))):
        cam = camera(scene, f"Look {label}", yaw, 0.05, head, height * 0.21)
        light_from(scene, yaw)
        faces.append(render(scene, cam, f"{tmp}-{label}.png", W, 320, line=2.0))
    # in play the figure is about 100 pixels tall, seen from 34 degrees up
    cam = camera(scene, "Look game", math.radians(30), PITCH, body, height * 1.5)
    light_from(scene, math.radians(30))
    game = render(scene, cam, f"{tmp}-game.png", 100, 150, line=1.0)
    game = np.repeat(np.repeat(game, 2, axis=0), 2, axis=1)  # shown at 2x, like the screenshots
    # lay out: four full-body views across the top, faces and the game view below
    sheet = np.ones((H + 320 + 30, W * 4 + 50, 4), dtype=np.float32)
    sheet[..., :3] = PAPER  # saved as an 8-bit sRGB image, so no conversion
    for i, tile in enumerate(tiles):
        sheet[320 + 30:320 + 30 + H, 10 + i * (W + 10):10 + i * (W + 10) + W] = tile
    for i, tile in enumerate(faces):
        sheet[10:330, 10 + i * (W + 10):10 + i * (W + 10) + W] = tile
    gh, gw = game.shape[:2]
    sheet[10:10 + gh, 10 + 2 * (W + 10):10 + 2 * (W + 10) + gw] = game
    # Blender image rows run bottom-up, so the faces and game view (low rows) end up along the bottom
    img = bpy.data.images.new("sheet", sheet.shape[1], sheet.shape[0], alpha=True)
    img.pixels = sheet.ravel()
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()
    print("SHEET", out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv else "/tmp/lookdev.png"
    only = argv[argv.index("--only") + 1].split(",") if "--only" in argv else None
    contact_sheet(out, only)
