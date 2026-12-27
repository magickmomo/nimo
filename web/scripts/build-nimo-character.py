"""Blender source for the Three.js Nimo prototype.

From web/: blender -b --factory-startup --python scripts/build-nimo-character.py
"""
from pathlib import Path
import sys
from math import cos, sin, pi, copysign
import bpy

pebble = "--pebble" in sys.argv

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


def rounded(name, parent, xyz, dims, radius, material, segments=5):
    bpy.ops.mesh.primitive_cube_add()
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new("Rounded profile", "BEVEL")
    bevel.width = radius
    bevel.segments = segments
    bevel.harden_normals = True
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    normals = obj.modifiers.new("Flat panels", "WEIGHTED_NORMAL")
    normals.keep_sharp = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = xyz
    return obj


def soft_form(name, parent, xyz, dimensions, power, material, mottled=False):
    # Superellipsoid: round shoulders with a slightly flatter underside than an egg.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=18, radius=1)
    obj = bpy.context.object
    obj.name = name
    if mottled:
        colors = obj.data.color_attributes.new(name="Felt tint", type="FLOAT_COLOR", domain="POINT")
    for i, vert in enumerate(obj.data.vertices):
        x, y, z = vert.co
        if mottled:
            # Subtle felt-like tone variation, carried by vertex colours without a texture download.
            tint = .965 + .035 * sin(x * 131 + y * 99 + z * 61) * cos(y * 77 - z * 39)
            colors.data[i].color = (tint, tint, tint * .994, 1)
        coords = tuple(copysign(abs(c) ** power, c) * d / 2 for c, d in zip((x, y, z), dimensions))
        if pebble and name == "Outer shell":
            # Rounder, broad lower cheeks with an understated narrow dome.
            taper = 1 - .13 * z
            coords = (coords[0] * taper, coords[1] * taper, coords[2])
        vert.co = coords
    if mottled:
        obj.data.color_attributes.active_color = colors
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.materials.append(material)
    obj.parent = parent
    obj.location = xyz
    return obj


def face_panel(name, parent, xyz, width, height, depth, radius, material):
    # Bevel before compressing the depth so the face still has rounded corners.
    obj = rounded(name, parent, xyz, (width, height, height), radius, material)
    obj.scale.y = depth / height
    return obj


def eye(name, parent, xyz, material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=.043)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.parent = parent
    obj.location = xyz
    obj.scale.y = .38


cream = color("Cream felt shell", "F8E7C9")
plum = color("Plum felt trim", "644D70")
glass = color("Deep plum visor", "41334D")
amber = color("Soft golden eyes", "F9DF8F", .45)
root = group("Nimo")
root.scale = (.84, .84, .84)
leg_extension = .14
# Start the hip pivots inside the shell, not at the rounded underside.
hip_inset = .105
body = group("Shell", (0, 0, .21 + leg_extension), root)
soft_form("Outer shell", body, (0, 0, .389), (.76, .65, .75) if pebble else (.66, .55, .75), .98 if pebble else .75, cream, mottled=True)
# Preserve the old faceplate and move it only enough to clear the curved shell.
face_offset = .038 if pebble else 0
face_width = .92 if pebble else 1
face_height = .97 if pebble else 1
face_panel("Face rim", body, (0, -.237-face_offset, .454), .548*face_width, .378*face_height, .132, .165, plum)
face_panel("Face inset", body, (0, -.294-face_offset, .459), .497*face_width, .325*face_height, .063, .155, glass)

for sign, side in ((-1, "L"), (1, "R")):
    eye("Eye_" + side, body, (sign * .107 * face_width, -.326-face_offset, .465), amber)
    for row, y, w in (("Front", -.115, .087), ("Hind", .127, .087)):
        # Preserve the standing height and sole position as we move the hip in.
        extension = leg_extension + hip_inset
        foot = group("Leg_" + row + "_" + side, (sign * w, y, .245 + extension), root)
        rounded("Leg " + row + " " + side, foot, (0, 0, -.083 - extension / 2),
                (.094, .106, .209 + extension), .046, plum, segments=3)
        rounded("Foot " + row + " " + side, foot, (0, -.035, -.199 - extension),
                (.122, .154, .092), .045, plum, segments=4)

def helmet_dome(parent, material):
    sides, bands = 24, 6
    verts = []
    for row in range(bands):
        angle = pi * row / (2 * bands)
        for side in range(sides):
            turn = 2 * pi * side / sides
            verts.append((.337 * cos(angle) * cos(turn),
                          .281 * cos(angle) * sin(turn),
                          .660 + .222 * sin(angle)))
    top = len(verts)
    verts.append((0, 0, .882))
    faces = []
    for row in range(bands - 1):
        for side in range(sides):
            a, b = row * sides + side, row * sides + (side + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces += [((bands - 1) * sides + side, (bands - 1) * sides + (side + 1) % sides, top)
              for side in range(sides)]
    faces.append(tuple(reversed(range(sides))))
    mesh = bpy.data.meshes.new("Rounded helmet dome")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Helmet dome", mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.data.materials.append(material)
    for polygon in mesh.polygons[:-1]:
        polygon.use_smooth = True


def lamp_part(parent, name, y, radius, depth, material):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=radius, depth=depth)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = (0, y, .746)
    obj.rotation_euler.x = pi / 2
    obj.data.materials.append(material)
    bevel = obj.modifiers.new("Soft lamp edges", "BEVEL")
    bevel.width = .007
    bevel.segments = 2


ochre = color("Honey ochre painted helmet", "D99C47")
edge = color("Brass trim", "92603F")
lens = color("Warm headlamp", "FFF1BD", .7)
helmet = group("MiningHelmet", parent=body)
helmet_dome(helmet, ochre)
def brim_layer(name, y, z, width, length, depth, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=.5, depth=depth * 2)
    rim = bpy.context.object
    rim.name = name
    rim.parent = helmet
    rim.location = (0, y, z)
    rim.scale = (width, length, .5)
    rim.data.materials.append(mat)
    soft = rim.modifiers.new("Rolled brim edge", "BEVEL")
    soft.width = .018
    soft.segments = 2


brim_layer("Helmet brim trim", -.018, .651, .696, .651, .052, edge)
brim_layer("Helmet brim", -.021, .671, .704, .664, .043, ochre)
lamp_part(helmet, "Lamp housing", -.278, .083, .092, plum)
lamp_part(helmet, "Lamp brass ring", -.329, .076, .028, edge)
lamp_part(helmet, "Lamp warm lens", -.347, .058, .014, lens)

output = Path(__file__).resolve().parents[1] / ("public/models/world-005/nimo-pebble.glb" if pebble else "public/models/world-005/nimo.glb")
bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB", export_apply=True, export_vertex_color="ACTIVE")

