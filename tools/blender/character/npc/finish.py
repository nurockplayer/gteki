# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: GTEki contributors
"""Bake the JP-02 face and textile finishes into the existing Rocketbox UV islands."""
from pathlib import Path

import bpy
import numpy as np

SOURCE = Path(__file__).resolve().parents[4] / "assets/library/source/jp02"


def swatch(code):
    return np.power(np.array(list(bytes.fromhex(code[1:]))) / 255, 2.2)


def ramp(lo, hi, x):
    a = np.clip((x-lo)/(hi-lo), 0, 1)
    return a*a*(3-2*a)


def complexion(rgb, recipe):
    # Register the sheet's pupil centres, nose base and lip line to the common
    # Rocketbox head unwrap. Use a narrower sampling window around the eyes:
    # the eyelids are on the head but each moving eyeball has its own UV island.
    sheet, lx, ly, rx, ry, nx, ny, mx, my, mouth = recipe["portrait"]
    source = bpy.data.images.load(str(SOURCE / f"faces-{sheet}.jpg"))
    width, height = source.size
    photo = np.empty(width*height*4, dtype=np.float32)
    source.pixels.foreach_get(photo)
    bpy.data.images.remove(source)
    photo = photo.reshape(height, width, 4)[::-1, :, :3]
    h, w = rgb.shape[:2]
    y, x = np.mgrid[:h, :w]
    x = (x+.5)*512/w-256
    y = 512-(y+.5)*512/h
    # Balance the neck and ears against the subject's cheek. Preserve values on
    # the eyelid, inner mouth and eye islands and on the underlying hair texture.
    skin = rgb.mean(axis=2)
    sample = photo[ly+32:ly+47, lx+9:lx+21].mean(axis=(0, 1)) ** 2.2
    mask = (abs(x+37)<7) & (abs(y-169)<7)
    correction = np.clip(sample / rgb[mask].mean(axis=0), .65, 1.55)
    blend = ramp(.055,.22,skin)*ramp(375,290,y)
    rgb *= 1+blend[..., None]*(correction-1)*.8
    forehead = ramp(70, 108, y)
    edge = ramp(99, 63, abs(x)) * ramp(255, 222, y) * forehead
    # Retain the donor's hairline and sideburns, including swept bangs.
    fringe = ramp(108, 124, y) * ramp(74, 52, abs(x))
    edge *= np.maximum(fringe, ramp(.035, .19, skin))
    rows, cols = np.nonzero(edge)
    u, v = x[rows, cols], y[rows, cols]
    eye_line = (ly+ry)/2 + (ry-ly)*u/71
    centre = np.interp(v, [145, 181, 207], [(rx+lx)/2, nx, mx])
    scale = np.interp(v, [145, 181, 207], [(rx-lx)/71, (rx-lx)/69, mouth/55])
    tx = centre + scale*u
    mid = (ly+ry)/2
    span = rx-lx
    ty = np.interp(v, [62, 113, 135, 145, 181, 207, 255],
                   [mid-1.06*span, mid-.48*span, mid-.125*span, mid, ny, my, my+mouth*.93])
    ty += (eye_line-(ly+ry)/2) * ramp(181, 145, v)
    lid = np.exp(-((abs(u)-35.5)/17)**4 - ((v-145)/10)**2)
    ty += (v-145)*1.18*lid
    # Fade before the portrait contour, tapering toward the chin and temples.
    width_limit = np.interp(v, [80, 116, 153, 193, 225, 250], [.68,.84,.99,.93,.75,.46])
    edge[rows, cols] *= ramp(1., .72, abs(tx-centre)/(span*width_limit))
    a = np.clip(tx, 0, width-2).astype(int)
    b = np.clip(ty, 0, height-2).astype(int)
    fx, fy = (tx-a)[:, None], (ty-b)[:, None]
    texel = (photo[b, a]*(1-fx)+photo[b, a+1]*fx)*(1-fy) + (photo[b+1, a]*(1-fx)+photo[b+1, a+1]*fx)*fy
    neutral = np.where(texel <= .04045, texel/12.92, ((texel+.055)/1.055)**2.4)
    # Keep short brow hairs legible on the compressed forehead UVs.
    brow = ramp(141, 133, v)*ramp(106,119,v)*ramp(10,14,abs(u))*ramp(65,56,abs(u))
    neutral *= 1 + .14*brow[:, None]
    fade = edge[rows, cols, None]
    rgb[rows, cols] = rgb[rows, cols]*(1-fade) + neutral*fade

    # Soften the printed sclera and retain a separate dark brown iris with
    # a small catchlight. The eyes remain weighted to LeftEye and RightEye.
    radius = np.hypot(x+121, y-476)
    iris = ramp(8.5, 7.2, radius)
    pupil = np.clip((radius-2.7)/4, 0, 1)[..., None] * swatch("#563729")
    pupil += .009 + .82 * np.exp(-((x+123)**2+(y-473)**2)/1.7)[..., None]
    iris = (.82*iris)[..., None]
    rgb[:] = rgb*(1-iris)+pupil*iris


def cloth(rgb, recipe):
    # Patterns share the original weave, folds, button holes and garment seams.
    # Each block maps the separate panels in one donor's UV layout.
    top, bottom = map(swatch, recipe["cloth"])
    person = recipe["id"]
    h, w = rgb.shape[:2]
    v, u = np.mgrid[:h, :w]
    x, y = abs((u+.5)/w-.5), 1-(v+.5)/h
    light = rgb.mean(axis=2)
    def dye(mask, shade, reference, weave=1):
        value = ((light[mask]+.003) / (reference**2.2+.003)) ** .78
        rgb[mask] = (value * (weave if np.isscalar(weave) else weave[mask]))[:, None] * shade
    if person in ("sora", "takumi"):
        # A matching suit and a combination jacket. Keep cotton collar whites.
        jacket = (y<.85) & (light<.17)
        base = .16 if person == "sora" else .067
        dye(jacket & (x>.18) & (y<.43), bottom, base)
        dye(jacket & ((x<=.18) | (y>=.43)), top, base,
            1-.085*(np.cos(2*np.pi*u*66/w)>.80))
        tie = (y>.855) & (x<.14) & (light>.001)
        stripe = ((u+v*1.6)/w*22) % 1
        dye(tie, swatch("#385272" if person == "takumi" else "#523645"),
            .37 if person == "takumi" else .135, 1 + 1.5*(stripe<.14))
    elif person in ("haru", "naoto", "kei"):
        trousers = (x>.185) & (y<.445) & (light<.09)
        dye(trousers, bottom, {"haru":.15, "naoto":.08, "kei":.125}[person])
        shirt = (light>.065) & ((y<(.835 if person != "haru" else .726)) | (x<.155))
        pattern = 1-.16*((u*65/w)%1<.24) if person == "naoto" else 1
        dye(shirt, top, {"haru":.68,"naoto":.90,"kei":.72}[person], pattern)
    else:
        # Women's tops run shoulder to shoulder. Trousers and skirt are
        # separate side islands below the sleeves, the hands sit above them.
        base, hem, belt, edge = {
            "mio": (.47, .56, .98, .21), "kaede": (.75, .56, .98, .205),
            "rin": (.30, .51, 1., .24), "yui": (.76, .52, .77, .192),
            "aki": (.29, .51, .72, .21),
        }[person]
        knit = ((x<edge) & (y<(.91 if person in ("mio","rin") else .755))) | ((y>.293) & (y<hem-.022))
        shade = np.ones_like(knit)
        if person == "kaede":
            shade &= rgb[:, :, 0] > rgb[:, :, 2]
        if person == "yui":
            # Preserve the shirt collar. Treat the sweater front around it as a continuous knit.
            shade &= (x>.071) | (y<.365) | (y>.552) | (rgb[..., 2] < rgb[..., 0]*1.03)
            shade &= y<.775
        if person == "aki":
            knit |= (x<.17) & (y>.75)
            shade = rgb[:, :, 2] >= rgb[:, :, 0]
        dye(knit & shade, top, base)
        dye((x>edge) & (y>hem) & (y<belt), bottom,
            {"mio":.13,"kaede":.24,"rin":.06,"yui":.19,"aki":.055}[person])
    np.clip(rgb, 0, 1, out=rgb)
