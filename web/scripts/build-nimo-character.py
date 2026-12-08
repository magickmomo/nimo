"""Blender source for the Three.js Nimo prototype.

From web/: blender -b --factory-startup --python scripts/build-nimo-character.py
"""
from pathlib import Path
import bpy

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)


def linear(v):
    v /= 255
    return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4


def color(name, hex_color, glow=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    rgb = tuple(linear(int(hex_color[i:i + 2], 16)) for i in (0, 2, 4))
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = .88
    if glow:
        shader.inputs["Emission Color"].default_value = (*rgb, 1)
        shader.inputs["Emission Strength"].default_value = glow
    return material


def group(name, xyz=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = xyz
    return obj


def rounded(name, parent, xyz, dims, radius, material):
    bpy.ops.mesh.primitive_cube_add()
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new("Rounded profile", "BEVEL")
    bevel.width = radius
    bevel.segments = 5
    bevel.harden_normals = True
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    normals = obj.modifiers.new("Flat panels", "WEIGHTED_NORMAL")
    normals.keep_sharp = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = xyz
    return obj


cream = color("Oat shell", "F5E8C7")
plum = color("Plum trim", "534762")
glass = color("Indigo face", "38354E")
amber = color("Soft golden eyes", "F6E5A6", .45)
root = group("Nimo")
body = group("Shell", (0, 0, .24), root)
rounded("Outer shell", body, (0, 0, .45), (.65, .46, .79), .205, cream)
rounded("Face rim", body, (0, -.216, .51), (.51, .137, .378), .065, plum)
rounded("Face inset", body, (0, -.282, .515), (.444, .042, .312), .02, glass)
for sign, side in ((-1, "L"), (1, "R")):
    rounded("Eye " + side, body, (sign * .105, -.305, .526), (.095, .045, .109), .02, amber)
    arm = group("Arm_" + side, (sign * .312, 0, .38), body)
    rounded("Arm " + side, arm, (sign * .013, -.015, -.105), (.116, .137, .27), .056, plum)
    foot = group("Leg_" + side, (sign * .142, 0, .285), root)
    rounded("Leg " + side, foot, (0, 0, -.092), (.11, .13, .235), .051, plum)
    rounded("Foot " + side, foot, (0, -.041, -.235), (.14, .209, .10), .049, plum)

output = Path(__file__).resolve().parents[1] / "public/models/world-005/nimo.glb"
bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB", export_apply=True)
