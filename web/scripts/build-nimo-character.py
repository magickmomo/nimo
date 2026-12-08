"""Blender source for the Three.js Nimo prototype.

From web/: blender -b --factory-startup --python scripts/build-nimo-character.py
"""
from pathlib import Path
from math import cos, sin, pi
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


cream = color("Oat shell", "F5E8C7")
plum = color("Plum trim", "534762")
glass = color("Indigo face", "38354E")
amber = color("Soft golden eyes", "F6E5A6", .45)
root = group("Nimo")
root.scale = (.84, .84, .84)
leg_extension = .14
# Start the hip pivots inside the shell, not at the rounded underside.
hip_inset = .105
body = group("Shell", (0, 0, .21 + leg_extension), root)
rounded("Outer shell", body, (0, 0, .405), (.66, .55, .71), .239, cream)
face_panel("Face rim", body, (0, -.239, .468), .502, .362, .119, .135, plum)
face_panel("Face inset", body, (0, -.295, .473), .455, .311, .047, .116, glass)

for sign, side in ((-1, "L"), (1, "R")):
    eye("Eye_" + side, body, (sign * .103, -.32, .484), amber)
    for row, y, w in (("Front", -.115, .111), ("Hind", .127, .133)):
        # Preserve the standing height and sole position as we move the hip in.
        extension = leg_extension + hip_inset
        foot = group("Leg_" + row + "_" + side, (sign * w, y, .245 + extension), root)
        rounded("Leg " + row + " " + side, foot, (0, 0, -.083 - extension / 2),
                (.102, .111, .209 + extension), .048, plum)
        rounded("Foot " + row + " " + side, foot, (0, -.035, -.199 - extension),
                (.122, .162, .092), .045, plum)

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

output = Path(__file__).resolve().parents[1] / "public/models/world-005/nimo.glb"
bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB", export_apply=True)
