import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import multer from "multer";

const prisma = new PrismaClient();
const app = express();
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const uploadsDir = path.join(process.cwd(), "uploads");

app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:3000" }));
app.use(express.json());
app.use("/uploads", express.static(uploadsDir));

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (_req, file, cb) =>
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.]/g, "_")}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const auth: express.RequestHandler = (req, res, next) => {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return void res.status(401).json({ error: "Unauthorized" });
  try {
    jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
};

app.get("/api/health", (_req, res) => void res.json({ ok: true }));

// Admin login
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  const admin = await prisma.admin.findUnique({ where: { email } });
  if (!admin || !(await bcrypt.compare(password, admin.password)))
    return void res.status(401).json({ error: "Invalid credentials" });
  const token = jwt.sign({ id: admin.id }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token });
});

const slugify = (v: string) =>
  v.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// Public: list categories
app.get("/api/categories", async (_req, res) => {
  res.json(await prisma.category.findMany({ orderBy: { name: "asc" } }));
});

// Admin: create category
app.post("/api/categories", auth, async (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name) return void res.status(400).json({ error: "Name required" });
  const slug = slugify(name);
  const exists = await prisma.category.findFirst({ where: { OR: [{ name }, { slug }] } });
  if (exists) return void res.status(409).json({ error: "Category already exists" });
  res.status(201).json(await prisma.category.create({ data: { name, slug } }));
});

// Admin: rename category (also renames it on existing projects)
app.put("/api/categories/:id", auth, async (req, res) => {
  const id = Number(req.params.id);
  const name = String(req.body.name || "").trim();
  if (!name) return void res.status(400).json({ error: "Name required" });
  const old = await prisma.category.findUnique({ where: { id } });
  if (!old) return void res.status(404).json({ error: "Not found" });
  const updated = await prisma.category.update({ where: { id }, data: { name, slug: slugify(name) } });
  await prisma.project.updateMany({ where: { category: old.name }, data: { category: name } });
  res.json(updated);
});

// Admin: delete category (projects keep their label)
app.delete("/api/categories/:id", auth, async (req, res) => {
  await prisma.category.delete({ where: { id: Number(req.params.id) } });
  res.status(204).end();
});

// Public: single project
app.get("/api/projects/:id", async (req, res) => {
  const project = await prisma.project.findUnique({ where: { id: Number(req.params.id) } });
  if (!project) return void res.status(404).json({ error: "Not found" });
  res.json(project);
});

// Public: list projects
app.get("/api/projects", async (_req, res) => {
  res.json(await prisma.project.findMany({ orderBy: { createdAt: "desc" } }));
});

// Admin: create project (multipart with `image`)
app.post("/api/projects", auth, upload.single("image"), async (req, res) => {
  if (!req.file) return void res.status(400).json({ error: "Image required" });
  const { title, category, description, liveUrl, featured } = req.body;
  const project = await prisma.project.create({
    data: {
      title,
      category,
      description,
      liveUrl: liveUrl || null,
      featured: featured === "true",
      imageUrl: `/uploads/${req.file.filename}`,
    },
  });
  res.status(201).json(project);
});

// Admin: update project
app.put("/api/projects/:id", auth, upload.single("image"), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return void res.status(404).json({ error: "Project not found" });

  const { title, category, description, liveUrl, featured } = req.body;
  const project = await prisma.project.update({
    where: { id },
    data: {
      title,
      category,
      description,
      liveUrl: liveUrl || null,
      featured: featured === "true",
      ...(req.file ? { imageUrl: `/uploads/${req.file.filename}` } : {}),
    },
  });
  res.json(project);
});

// Admin: delete project
app.delete("/api/projects/:id", auth, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return void res.status(404).json({ error: "Project not found" });

  await prisma.project.delete({ where: { id } });
  res.status(204).end();
});

// Public: contact form
app.post("/api/messages", async (req, res) => {
  const { name, email, body } = req.body;
  if (!name || !email || !body) return void res.status(400).json({ error: "Missing fields" });
  res.status(201).json(await prisma.message.create({ data: { name, email, body } }));
});

// Admin: read messages
app.get("/api/messages", auth, async (_req, res) => {
  res.json(await prisma.message.findMany({ orderBy: { createdAt: "desc" } }));
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`API running on http://localhost:${port}`));
