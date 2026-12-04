"""Generate the Dade City pedestrian kit with Blender and the MPFB extension."""

import argparse
import importlib
from pathlib import Path
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Quaternion, Vector


PROFILES = (
    ("young", "african", "female", .37, .39),
    ("young", "asian", "female", .42, .58),
    ("young", "caucasian", "male", .48, .72),
    ("young", "african", "male", .57, .62),
    ("middleage", "asian", "male", .35, .46),
    ("middleage", "african", "female", .67, .43),
    ("middleage", "caucasian", "female", .48, .57),
    ("middleage", "caucasian", "male", .73, .35),
    ("old", "african", "male", .42, .40),
    ("old", "asian", "female", .37, .36),
    ("old", "caucasian", "male", .59, .34),
    ("old", "caucasian", "female", .52, .41),
)
AGES = {"young": .41, "middleage": .59, "old": .78}
OUTFITS = {
    "female": ("female_casualsuit01", "female_casualsuit02", "female_sportsuit01", "female_elegantsuit01"),
    "male": ("male_casualsuit01", "male_casualsuit02", "male_casualsuit03", "male_casualsuit04"),
}
HAIR = {
    "female": ("bob01", "braid01", "ponytail01", "short02"),
    "male": ("short01", "short02", "afro01", "short03"),
}
SHOES = ("shoes01", "shoes02", "shoes03")
SLOTS = 8
TILE = 256
BLEED = 8


def resolve_property(path, key):
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        parts = line.strip().split(maxsplit=1)
        if len(parts) == 2 and parts[0].lower() == key.lower():
            return (path.parent / parts[1].strip().replace("\\", "/")).resolve()
    raise ValueError(f"{key} not found in {path}")


def asset(root, category, name):
    source = root / category / name / (name + ".mhclo")
    return source, resolve_property(resolve_property(source, "material"), "diffuseTexture")


class Atlas:
    def __init__(self):
        self.pixels = np.zeros((TILE * SLOTS, TILE * SLOTS, 4), dtype=np.float32)
        self.pixels[:, :, 3] = 1
        self.tiles = {}
        material = self.material = bpy.data.materials.new("Crowd atlas")
        material.use_nodes = True
        material.use_backface_culling = False
        image = self.image = bpy.data.images.new("Crowd atlas", TILE * SLOTS, TILE * SLOTS, alpha=True)
        image.alpha_mode = "STRAIGHT"
        nodes = material.node_tree.nodes
        bsdf = nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = .82
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = image
        material.node_tree.links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
        material.node_tree.links.new(texture.outputs["Alpha"], bsdf.inputs["Alpha"])
        material.surface_render_method = "DITHERED"
        material.alpha_threshold = .35

    def assign(self, obj, path, opaque):
        key = (path, opaque)
        if key not in self.tiles:
            index = len(self.tiles)
            if index >= SLOTS ** 2:
                raise ValueError("Crowd atlas is full")
            x, y = index % SLOTS, index // SLOTS
            self.tiles[key] = x, y
            image = bpy.data.images.load(str(path), check_existing=False)
            size = TILE - 2 * BLEED
            image.scale(size, size)
            pixels = np.empty(size * size * 4, dtype=np.float32)
            image.pixels.foreach_get(pixels)
            bpy.data.images.remove(image)
            pixels = pixels.reshape((size, size, 4))
            if opaque:
                pixels[:, :, 3] = 1
            self.pixels[y*TILE:(y+1)*TILE, x*TILE:(x+1)*TILE] = np.pad(
                pixels, ((BLEED, BLEED), (BLEED, BLEED), (0, 0)), mode="edge",
            )
        x, y = self.tiles[key]
        uv = obj.data.uv_layers.active
        if uv is None:
            raise ValueError(f"Missing UV on {obj.name}")
        for loop in uv.uv:
            u, v = loop.vector
            size = TILE - 2 * BLEED - 1
            loop.vector = ((x*TILE + BLEED + .5 + max(0, min(1, u))*size)/(TILE*SLOTS),
                           (y*TILE + BLEED + .5 + max(0, min(1, v))*size)/(TILE*SLOTS))
        obj.data.materials.clear()
        obj.data.materials.append(self.material)
        for polygon in obj.data.polygons:
            polygon.material_index = 0

    def finish(self, path):
        self.image.pixels.foreach_set(self.pixels.ravel())
        self.image.filepath_raw = str(path)
        self.image.file_format = "PNG"
        self.image.save()
        self.image.pack()


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_mesh_modifiers(obj):
    activate(obj)
    if obj.data.shape_keys:
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    for modifier in list(obj.modifiers):
        if modifier.type == "ARMATURE":
            obj.modifiers.move(list(obj.modifiers).index(modifier), len(obj.modifiers) - 1)
        elif modifier.type == "MASK":
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        else:
            obj.modifiers.remove(modifier)


def density(obj, ratio):
    activate(obj)
    decimate = obj.modifiers.new("Crowd LOD", "DECIMATE")
    decimate.ratio = ratio
    obj.modifiers.move(len(obj.modifiers) - 1, 0)
    bpy.ops.object.modifier_apply(modifier=decimate.name)


def static_lod(source, rig, name, ratio):
    mesh = source.copy()
    mesh.data = source.data.copy()
    bpy.context.collection.objects.link(mesh)
    mesh.name = name
    density(mesh, ratio)
    for side, sign in (("l", 1), ("r", -1)):
        bone = rig.pose.bones[f"upperarm_{side}"]
        axis = bone.bone.matrix_local.to_quaternion().inverted() @ Vector((0, 1, 0))
        bone.rotation_mode = "QUATERNION"
        bone.rotation_quaternion = Quaternion(axis, sign * .59)
    bpy.context.view_layer.update()
    activate(mesh)
    armature = next(mod for mod in mesh.modifiers if mod.type == "ARMATURE")
    bpy.ops.object.modifier_apply(modifier=armature.name)
    for side in ("l", "r"):
        rig.pose.bones[f"upperarm_{side}"].rotation_quaternion = Quaternion()
    mesh.parent = None
    return mesh


def generate_variant(root, atlas, service, targets, index, style, profile):
    age, ancestry, fit, weight, muscle = profile
    macro = targets.get_default_macro_info_dict()
    macro.update(gender=.12 if fit == "female" else .88, age=AGES[age], weight=weight, muscle=muscle)
    macro["race"] = {key: (.82 if key == ancestry else .09) for key in macro["race"]}
    name = f"crowd_{index:02d}_{style}"
    body = service.create_human(macro_detail_dict=macro)
    rig = service.add_builtin_rig(body, "game_engine")
    rig.name = name
    skin_tag = f"{age}_{ancestry}_{fit}"
    atlas.assign(body, resolve_property(root / "skins" / skin_tag / f"{skin_tag}.mhmat", "diffuseTexture"), True)
    parts = [
        ("clothes", OUTFITS[fit][(index + style) % 4], "Clothes", True),
        ("clothes", SHOES[(index + style) % len(SHOES)], "Clothes", True),
        ("eyes", "low-poly", "Eyes", True),
    ]
    if style == 3:
        parts.append(("clothes", "fedora01", "Clothes", True))
    else:
        parts.append(("hair", HAIR[fit][(index + style) % 4], "Hair", False))
    meshes = [body]
    for category, item, role, opaque in parts:
        source, texture = asset(root, category, item)
        mesh = service.add_mhclo_asset(str(source), body, asset_type=role, subdiv_levels=0, material_type="NONE",
                                      import_subrig=False)
        atlas.assign(mesh, texture, opaque)
        meshes.append(mesh)
    for mesh in meshes:
        apply_mesh_modifiers(mesh)
    activate(body)
    for mesh in meshes:
        mesh.select_set(True)
    bpy.ops.object.join()
    body.name = name + "_near"
    density(body, .19)
    if style == 0:
        mid = static_lod(body, rig, f"crowd_{index:02d}_mid", .22)
        far = mid.copy()
        far.data = mid.data.copy()
        bpy.context.collection.objects.link(far)
        far.name = f"crowd_{index:02d}_far"
        density(far, .28)
    print(f"Generated {name}: {len(body.data.polygons)} faces", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", required=True, type=Path)
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--mpfb-module", default="bl_ext.user_default.mpfb")
    parser.add_argument("--gltfpack", default="gltfpack")
    parser.add_argument("--profiles", type=int, default=len(PROFILES))
    parser.add_argument("--variants", type=int, default=4)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    service = importlib.import_module(args.mpfb_module + ".services.humanservice").HumanService
    targets = importlib.import_module(args.mpfb_module + ".services.targetservice").TargetService
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    atlas = Atlas()
    args.work.mkdir(parents=True, exist_ok=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    for index, profile in enumerate(PROFILES[:args.profiles]):
        for style in range(args.variants):
            generate_variant(args.assets, atlas, service, targets, index, style, profile)
    atlas.finish(args.work / "crowd-atlas.png")
    raw = args.work / "crowd-raw.glb"
    bpy.ops.export_scene.gltf(filepath=str(raw), export_format="GLB", export_animations=False, export_normals=True,
                              export_apply=False, export_image_format="AUTO")
    subprocess.run([args.gltfpack, "-i", str(raw), "-o", str(args.output), "-c", "-tc", "-tu", "-kn", "-km"], check=True)


if __name__ == "__main__":
    main()
