# 使用 Node.js 18 轻量版作为基础镜像
FROM node:18-slim

# 针对 better-sqlite3 如果需要编译原生模块，安装 Python 和构建工具
RUN apt-get update && apt-get install -y python3 make g++ sqlite3 && rm -rf /var/lib/apt/lists/*

# 设置应用工作目录
WORKDIR /app

# 先复制 package.json 文件，利用 Docker 缓存加速依赖安装
COPY package*.json ./

# 安装应用依赖
RUN npm install

# 复制整个项目到工作目录
COPY . .

# 暴露 3000 端口
EXPOSE 3000

# 配置容器启动命令
CMD ["npm", "start"]
