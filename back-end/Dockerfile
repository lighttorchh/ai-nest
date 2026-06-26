# Menggunakan image Node.js versi ringan
FROM node:18-alpine

# Menentukan direktori kerja di dalam container
WORKDIR /app

# Menyalin file package.json dan package-lock.json
COPY package*.json ./

# Menginstal dependencies
RUN npm install --production

# Menyalin seluruh source code backend
COPY . .

# Membuka port yang akan digunakan Node.js
EXPOSE 8080

# Menjalankan aplikasi

# Bagian paling bawah Dockerfile di folder back-end
CMD ["npm", "start"]