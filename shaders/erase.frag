#version 440
// The symbol's drawing with its erase shapes cut out: colour x (1 - erase alpha).
layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;
layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;
};
layout(binding = 1) uniform sampler2D source;
layout(binding = 2) uniform sampler2D eraser;
void main() {
    fragColor = texture(source, qt_TexCoord0) * (1.0 - texture(eraser, qt_TexCoord0).a) * qt_Opacity;
}
