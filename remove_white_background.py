from PIL import Image

# 读取图片
img_path = r"D:\Download\ChatGPT Image 2026年8月8日 15_04_48.png"
img = Image.open(img_path)

# 转换为RGBA模式（如果不是的话）
img = img.convert("RGBA")

# 获取图片数据
datas = img.getdata()

# 创建新的像素数据列表
new_data = []

# 定义白色的阈值（考虑到可能不是纯白色）
white_threshold = 240

for item in datas:
    # 如果像素接近白色（R, G, B都大于阈值），则设为透明
    if item[0] > white_threshold and item[1] > white_threshold and item[2] > white_threshold:
        # 设置为完全透明
        new_data.append((255, 255, 255, 0))
    else:
        # 保持原像素
        new_data.append(item)

# 更新图片数据
img.putdata(new_data)

# 保存回原路径
img.save(img_path, "PNG")
print(f"图片已处理完成，白色背景已替换为透明色: {img_path}")
