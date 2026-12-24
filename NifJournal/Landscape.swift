import SwiftUI

extension Color {
    init(rgb n: Int) {
        self.init(
            red: Double(n >> 16) / 255, green: Double((n >> 8) & 255) / 255, blue: Double(n & 255) / 255)
    }
    static let pine = Color(rgb: 0x143D37)
    static let paper = Color(rgb: 0xFFFCF5)
    static let poppy = Color(rgb: 0xEF5928)
}

// Local coordinates let the same drawing work on a cover or a postage stamp.
struct Pen {
    var ctx: GraphicsContext
    var x: CGFloat = 0
    var y: CGFloat = 0
    var scale: CGFloat = 1

    func at(_ a: CGFloat, _ b: CGFloat, _ s: CGFloat = 1) -> Pen {
        Pen(ctx: ctx, x: x + a * scale, y: y + b * scale, scale: s * scale)
    }
    func pt(_ a: CGFloat, _ b: CGFloat) -> CGPoint {
        CGPoint(x: x + a * scale, y: y + b * scale)
    }
    func oval(_ c: Int, _ a: CGFloat, _ b: CGFloat, _ r: CGFloat, _ h: CGFloat) {
        ctx.fill(
            Path(
                ellipseIn: CGRect(
                    x: x + (a - r) * scale, y: y + (b - h) * scale, width: 2 * r * scale,
                    height: 2 * h * scale)), with: .color(Color(rgb: c)))
    }
    // First pair is the start. Each subsequent group is a cubic Bézier segment.
    func curve(_ c: Int, _ v: [CGFloat], _ width: CGFloat = 0) {
        var path = Path()
        path.move(to: pt(v[0], v[1]))
        var i = 2
        while i + 5 < v.count {
            path.addCurve(
                to: pt(v[i + 4], v[i + 5]), control1: pt(v[i], v[i + 1]), control2: pt(v[i + 2], v[i + 3]))
            i += 6
        }
        if width > 0 {
            ctx.stroke(
                path, with: .color(Color(rgb: c)),
                style: StrokeStyle(lineWidth: width * scale, lineCap: .round, lineJoin: .round))
        } else {
            path.closeSubpath()
            ctx.fill(path, with: .color(Color(rgb: c)))
        }
    }
    func poly(_ c: Int, _ v: [CGFloat]) {
        var path = Path()
        path.move(to: pt(v[0], v[1]))
        var i = 2
        while i + 1 < v.count {
            path.addLine(to: pt(v[i], v[i + 1]))
            i += 2
        }
        path.closeSubpath()
        ctx.fill(path, with: .color(Color(rgb: c)))
    }
    func swift() {
        curve(
            0x204844,
            [0, 0, 4, -1, 9, 1, 11, 4, 13, 0, 17, -3, 23, -3, 17, -1, 14, 2, 11, 8, 8, 4, 5, 2, 0, 0])
    }
    func cloud() {
        curve(
            0xFFF4D3,
            [
                0, 0, 8, -4, 15, -4, 22, -4, 26, -14, 39, -17, 47, -12, 58, -35, 89, -27, 91, -10, 103, -13,
                107, -5, 109, -5, 124, -5, 132, -2, 136, 0,
            ])
        oval(0xFFF4D3, 28, 5, 24, 1)
    }
    func stonePine(_ dark: Int, _ light: Int) {
        curve(dark, [0, 0, 0, -32, -12, -48, -5, -89, -6, -54, 4, -28, 6, 0])
        curve(dark, [-1, -23, -7, -46, -31, -42, -42, -65, -25, -46, -8, -54, 1, -35])
        curve(dark, [-4, -41, 3, -63, 21, -56, 36, -76, 23, -53, 9, -54, -3, -34])
        curve(dark, [-5, -53, -13, -70, -29, -59, -33, -83, -24, -65, -11, -74, -4, -63])
        for j in 0..<9 {
            let a = CGFloat(j % 3)
            let b = CGFloat(j / 3)
            let u = (a - 1) * (37 - b * 6) - 5
            let v = -64 - b * 19 - ((j % 2 == 1) ? 8 : 0)
            oval(dark, u, v, 27 - b * 2, 11)
            oval(dark, u + 11, v - 7, 16, 9)
            oval(light, u + 6, v - 11, 14, 6)
            oval(light, u - 6, v - 8, 11, 5)
        }
    }
    func sprig(_ c: Int) {
        curve(c, [0, 0, -3, -16, -1, -30, 9, -46], 1.8)
        curve(c, [0, -6, -1, -23, -15, -24, -17, -31, -18, -18, -12, -10, 0, -6])
        curve(c, [1, -15, 4, -26, 14, -29, 21, -30, 18, -20, 10, -15, 1, -15])
        curve(c, [2, -28, -5, -33, -3, -42, -1, -47, 3, -40, 6, -35, 2, -28])
        curve(c, [6, -39, 6, -49, 14, -54, 19, -56, 18, -47, 13, -43, 6, -39])
    }
    func bloom(_ color: Int) {
        curve(0x164439, [0, 0, 0, -14, -4, -19, -1, -30], 1.7)
        oval(color, -5, -31, 4.5, 5)
        oval(color, 4, -33, 4, 5)
        oval(color, -1, -35, 5, 5)
        oval(color, 0, -30, 6, 4)
        oval(0xFFD554, 0, -30, 2.3, 2.3)
    }
    func fox() {
        let red = 0xF46727
        let shade = 0xC9431C
        let cream = 0xFFF3D7
        let black = 0x272C2C
        // Curled brush, with a cream tip.
        curve(shade, [8, 4, -17, 13, -71, 13, -72, -32, -52, -17, -20, -45, -5, -12])
        curve(red, [-11, -4, -40, -17, -47, 11, -68, -22, -42, -17, -13, -50, -9, -7])
        curve(
            cream,
            [
                -72, -32, -64, -25, -48, -29, -41, -28, -48, -24, -47, -22, -45, -21, -51, -21, -53, -18, -50,
                -13, -56, -16, -59, -13, -57, -9, -67, -12, -72, -23, -72, -32,
            ])
        // Haunch, chest and paws.
        curve(red, [-18, -51, -13, -37, -41, -22, -24, 1, -15, 8, 4, 5, 12, 2, 19, -4, 14, -32, 10, -51])
        curve(cream, [6, -38, 26, -33, 18, -10, 8, -4, 1, -10, -3, -29, 6, -38])
        oval(shade, -15, -9, 13, 14)
        oval(black, -7, 3, 10, 3.5)
        curve(black, [5, -16, 10, -5, 8, 0, 15, 1, 19, 8, 10, 6, 4, 6, 1, 1, 3, -11, 5, -16])
        // Windblown scarf.
        curve(
            0xE29812,
            [
                -9, -43, -21, -46, -36, -34, -50, -44, -45, -38, -48, -38, -52, -33, -35, -24, -26, -40, -11,
                -31,
            ])
        curve(0xFFCA39, [-20, -48, -25, -39, -14, -30, 15, -35, 20, -36, 18, -43, 15, -46])
        // Ears and profile.
        curve(shade, [0, -65, 9, -76, 13, -81, 18, -84, 22, -75, 23, -65, 18, -58])
        curve(
            red,
            [
                -20, -45, -30, -55, -28, -70, -27, -85, -18, -84, -10, -77, -6, -72, 13, -76, 19, -65, 23,
                -60, 27, -58, 32, -59, 36, -59, 31, -37, 0, -32, -20, -45,
            ])
        curve(0x783329, [-21, -63, -22, -68, -24, -74, -23, -79, -18, -76, -13, -70, -12, -67])
        curve(
            cream, [-22, -47, -2, -48, 0, -61, 17, -57, 23, -55, 29, -57, 36, -59, 28, -40, 3, -32, -22, -47])
        oval(black, 35, -59, 4, 3.5)
        oval(black, 11, -61, 2.6, 3.5)
        oval(0xFFFFFF, 12, -62, 0.9, 1)
        oval(0xFFAD78, 5, -55, 4, 2)
        curve(black, [20, -52, 22, -50, 26, -50, 28, -52], 1.2)
    }
}

struct Valley: View {
    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(rgb: 0xFFC39A), Color(rgb: 0xFFDEAC), Color(rgb: 0xFFF2C3), Color(rgb: 0xF3CE82),
                ], startPoint: .top, endPoint: .bottom)
            Canvas { context, size in
                let s = size.width / 400
                let p = Pen(ctx: context, y: size.height - 390 * s, scale: s)
                p.oval(0xFFF3BF, 304, 186, 57, 57)
                p.oval(0xFFFFDF, 304, 186, 49, 49)
                p.at(-36, 208, 1.14).cloud()
                p.at(316, 175, 0.85).cloud()
                p.at(126, 222, 0.51).cloud()
                p.at(214, 183, 0.91).swift()
                p.at(243, 167, 0.59).swift()
                p.at(251, 190, 0.45).swift()
                p.poly(
                    0xE9A568,
                    [
                        -2, 243, 36, 227, 57, 225, 99, 236, 152, 216, 175, 218, 188, 213, 223, 220, 260, 213,
                        302, 204, 343, 211, 405, 180, 405, 392, -2, 392,
                    ])
                p.poly(0xC68459, [174, 246, 257, 215, 288, 213, 303, 206, 286, 222, 254, 231, 221, 251])
                p.poly(
                    0x91A37B,
                    [
                        -2, 204, 47, 212, 69, 223, 95, 225, 153, 244, 209, 238, 266, 229, 320, 215, 342, 217,
                        401, 196, 401, 391, -2, 391,
                    ])
                p.curve(
                    0x598B76,
                    [
                        -2, 232, 68, 210, 153, 267, 205, 250, 291, 231, 300, 255, 404, 205, 402, 280, 402,
                        326, 402, 392, 320, 392, 140, 392, -2, 392,
                    ])
                p.curve(
                    0xB2BA65,
                    [
                        -2, 243, 77, 238, 140, 259, 226, 250, 292, 240, 349, 268, 402, 251, 402, 315, 402,
                        336, 402, 392, 280, 392, 160, 392, -2, 392,
                    ])
                // A narrow sunlit river twists down the valley.
                p.curve(
                    0xFFEDA9,
                    [
                        225, 250, 136, 259, 305, 257, 214, 268, 97, 279, 291, 284, 166, 313, 133, 320, 90,
                        306, 103, 302, 260, 278, 75, 281, 206, 265, 279, 258, 151, 258, 225, 250,
                    ])
                p.curve(
                    0x367666,
                    [
                        -2, 234, 68, 259, 149, 259, 176, 271, 95, 270, 166, 281, 174, 286, 105, 319, 29, 319,
                        -2, 319,
                    ])
                p.curve(
                    0x246251,
                    [
                        402, 222, 348, 231, 299, 263, 248, 266, 225, 268, 253, 272, 208, 275, 241, 284, 192,
                        297, 159, 313, 260, 332, 338, 348, 404, 341,
                    ])
                for i in 0..<34 {
                    let x = CGFloat(i) * 5
                    p.at(x, 246 + x * 0.16, CGFloat(5 + (i * 13) % 17) / 125).stonePine(0x367666, 0x367666)
                    p.at(400 - x, 239 + x * 0.19, CGFloat(8 + (i * 7) % 19) / 118).stonePine(
                        0x246251, 0x246251)
                }
                p.at(2, 340, 1.29).stonePine(0x164F46, 0x1F6150)
                p.at(61, 327, 0.65).stonePine(0x164F46, 0x1F6150)
                p.at(391, 321, 1.09).stonePine(0x174E42, 0x27644D)
                p.curve(
                    0x164F43,
                    [
                        -1, 266, 64, 265, 130, 335, 201, 321, 284, 301, 348, 257, 401, 264, 407, 328, 401,
                        366, 401, 392, 280, 392, 80, 392, -1, 392,
                    ])
                p.curve(
                    0x699444,
                    [
                        -2, 307, 79, 253, 188, 341, 300, 315, 350, 304, 359, 295, 404, 293, 404, 330, 403,
                        370, 404, 392, 302, 392, 115, 392, -2, 392,
                    ])
                p.curve(
                    0xB3BD4D,
                    [
                        -3, 310, 49, 266, 128, 294, 176, 308, 117, 303, 155, 316, 214, 326, 88, 320, 68, 348,
                        -3, 340,
                    ])
                p.oval(0x527536, 106, 310, 59, 6)
                p.at(133, 305, 1.04).fox()
                p.curve(
                    0x255F3E,
                    [
                        -2, 316, 102, 363, 233, 295, 409, 296, 402, 326, 404, 359, 403, 396, 291, 398, 104,
                        398, -2, 398,
                    ])
                for i in 0..<110 {
                    let x = CGFloat((i * 73) % 407)
                    let y = CGFloat((i * 29) % 30) + 321
                    p.oval(i % 3 == 0 ? 0xF7D269 : 0x82A345, x, y, 1.5, 0.85)
                }
                for i in 0..<17 {
                    let x = CGFloat(i) * 25
                    p.at(x, 363, CGFloat(40 + (i * 29) % 62) / 100).sprig(i % 2 == 0 ? 0x103F34 : 0x327247)
                    p.at(x + 3, 354, CGFloat(42 + (i * 7) % 55) / 100).bloom(i % 3 == 0 ? 0xFFF3CD : 0xFF9B31)
                }
                p.at(16, 354, 1.53).sprig(0x123F35)
                p.at(356, 357, 1.35).sprig(0x133F35)
                p.at(385, 353, 1.65).bloom(0xFF692E)
                p.at(41, 352, 1.25).bloom(0xFF7340)
            }
        }.accessibilityHidden(true)
    }
}

struct Stamp: View {
    let kind: Int
    var body: some View {
        ZStack {
            Color(rgb: [0xFDE0B1, 0xCDE6DF, 0xD4D9FC, 0xFFE0CB, 0xE1EACA][kind])
            Canvas { ctx, size in
                let p = Pen(ctx: ctx, scale: size.width / 64)
                switch kind {
                case 0:
                    p.oval(0xFFF6CB, 43, 22, 13, 13)
                    p.poly(0xD88652, [0, 35, 25, 24, 38, 31, 64, 19, 64, 64, 0, 64])
                    p.poly(0x418070, [0, 23, 17, 30, 44, 39, 64, 32, 64, 64, 0, 64])
                    p.poly(0x193F35, [0, 53, 32, 42, 64, 36, 64, 64, 0, 64])
                    p.at(52, 54, 0.29).stonePine(0x193F35, 0x275A41)
                    p.at(11, 19, 0.43).swift()
                case 1:
                    p.curve(0x543B27, [0, 55, 17, 43, 40, 58, 66, 39], 3)
                    p.poly(0x1E4348, [25, 30, 2, 36, 18, 37, 7, 46, 27, 38])
                    p.oval(0x183E4B, 33, 32, 16, 14)
                    p.oval(0x173943, 41, 21, 11, 11)
                    p.poly(0x543B27, [51, 20, 59, 24, 50, 25])
                    p.oval(0xED702C, 39, 33, 12, 12)
                    p.oval(0xFFF2B5, 45, 20, 2, 2)
                    p.curve(0x397278, [13, 35, 17, 28, 25, 24, 34, 27, 31, 35, 25, 38, 13, 35])
                case 2:
                    p.oval(0xFFF8DF, 34, 26, 17, 17)
                    p.oval(0xD4D9FC, 42, 19, 15, 15)
                    p.poly(0x6D75A7, [0, 45, 18, 35, 36, 45, 64, 32, 64, 64, 0, 64])
                    p.poly(0x293859, [0, 42, 33, 51, 64, 38, 64, 64, 0, 64])
                    p.poly(0x66629B, [47, 19, 49, 25, 55, 27, 49, 29, 47, 35, 45, 29, 39, 27, 45, 25])
                case 3:
                    p.at(24, 64, 0.83).sprig(0x447349)
                    p.at(21, 62, 1.24).bloom(0xF4522C)
                    p.at(44, 63, 0.9).bloom(0xF88A20)
                default:
                    p.at(35, 62, 0.92).sprig(0x165D48)
                    p.at(18, 72, 0.78).sprig(0x53945D)
                }
            }
        }.aspectRatio(1, contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: 18))
    }
}
