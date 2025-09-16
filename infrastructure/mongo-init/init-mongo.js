// infrastructure/mongo-init/01-setup-collections.js
// Configuración inicial: colecciones, índices, usuarios y categorías

print("🚀 MongoDB Setup - Part 1: Collections and Configuration");

// Cambiar a la base de datos del catálogo
db = db.getSiblingDB("catalog");

// Crear usuario para la aplicación si no existe
try {
  db.createUser({
    user: "catalog_user",
    pwd: "catalog_password",
    roles: [
      {
        role: "readWrite",
        db: "catalog",
      },
    ],
  });
  print("✅ Created catalog_user");
} catch (e) {
  print("ℹ️  User catalog_user already exists");
}

// Crear colecciones con validación de esquema
print("📋 Creating collections with schema validation...");

// Products collection
db.createCollection("products", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "sku",
        "name",
        "description",
        "category",
        "price",
        "stockQuantity",
      ],
      properties: {
        sku: {
          bsonType: "string",
          description: "SKU must be a string and is required",
          pattern: "^[A-Z0-9-]+$",
        },
        name: {
          bsonType: "string",
          minLength: 1,
          maxLength: 255,
          description: "Name must be a string between 1-255 characters",
        },
        description: {
          bsonType: "string",
          maxLength: 2000,
          description: "Description must be a string",
        },
        category: {
          bsonType: "string",
          description: "Category must be a string",
        },
        price: {
          bsonType: "number",
          minimum: 0,
          description: "Price must be a positive number",
        },
        discountPrice: {
          bsonType: "number",
          minimum: 0,
          description: "Discount price must be a positive number",
        },
        stockQuantity: {
          bsonType: "int",
          minimum: 0,
          description: "Stock quantity must be a non-negative integer",
        },
        reservedQuantity: {
          bsonType: "int",
          minimum: 0,
          description: "Reserved quantity must be a non-negative integer",
        },
        status: {
          bsonType: "string",
          enum: ["active", "inactive", "discontinued", "out_of_stock"],
          description: "Status must be one of the predefined values",
        },
      },
    },
  },
});

// Product Categories collection
db.createCollection("productcategories", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["name", "slug"],
      properties: {
        name: {
          bsonType: "string",
          minLength: 1,
          maxLength: 100,
          description: "Name is required and must be a string",
        },
        slug: {
          bsonType: "string",
          pattern: "^[a-z0-9-]+$",
          description: "Slug must be lowercase alphanumeric with hyphens",
        },
        isActive: {
          bsonType: "bool",
          description: "isActive must be a boolean",
        },
      },
    },
  },
});

// Inventory Logs collection
db.createCollection("inventorylogs", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["productId", "action", "quantity"],
      properties: {
        productId: {
          bsonType: "string",
          description: "Product ID is required",
        },
        action: {
          bsonType: "string",
          enum: [
            "reservation",
            "release",
            "sale",
            "restock",
            "adjustment",
            "return",
            "damage",
            "expired",
          ],
          description: "Action must be one of the predefined values",
        },
        quantity: {
          bsonType: "number",
          description: "Quantity is required",
        },
      },
    },
  },
});

print("✅ Collections created with validation");

// Crear índices para performance
print("🔍 Creating indexes...");

// Products indexes - Básicos
db.products.createIndex(
  { sku: 1 },
  { unique: true, name: "idx_products_sku_unique" },
);
db.products.createIndex(
  { category: 1, status: 1 },
  { name: "idx_products_category_status" },
);
db.products.createIndex(
  { name: "text", description: "text", tags: "text" },
  { name: "idx_products_text_search" },
);
db.products.createIndex(
  { "rating.score": -1, "rating.reviews": -1 },
  { name: "idx_products_rating" },
);
db.products.createIndex(
  { stockQuantity: 1, status: 1 },
  { name: "idx_products_stock_status" },
);
db.products.createIndex({ price: 1 }, { name: "idx_products_price" });

// Products indexes - Avanzados
db.products.createIndex(
  { brand: 1, category: 1 },
  { name: "idx_products_brand_category" },
);
db.products.createIndex(
  { "flags.featured": 1, status: 1 },
  { name: "idx_products_featured" },
);
db.products.createIndex(
  { "flags.trending": 1, status: 1 },
  { name: "idx_products_trending" },
);
db.products.createIndex(
  { createdAt: -1 },
  { name: "idx_products_created_desc" },
);
db.products.createIndex(
  { updatedAt: -1 },
  { name: "idx_products_updated_desc" },
);

// Índices compuestos para consultas complejas
db.products.createIndex(
  { category: 1, status: 1, price: 1 },
  { name: "idx_products_category_status_price" },
);
db.products.createIndex(
  { "flags.featured": 1, category: 1, status: 1 },
  { name: "idx_products_featured_category_status" },
);
db.products.createIndex(
  { stockQuantity: 1, minStockLevel: 1, status: 1 },
  { name: "idx_products_stock_levels" },
);
db.products.createIndex(
  { tags: 1, category: 1, status: 1 },
  { name: "idx_products_tags_category_status" },
);
db.products.createIndex(
  { brand: 1, "rating.score": -1, status: 1 },
  { name: "idx_products_brand_rating_status" },
);

// Product Categories indexes
db.productcategories.createIndex(
  { name: 1 },
  { unique: true, name: "idx_categories_name_unique" },
);
db.productcategories.createIndex(
  { slug: 1 },
  { unique: true, name: "idx_categories_slug_unique" },
);
db.productcategories.createIndex(
  { parentCategory: 1, isActive: 1 },
  { name: "idx_categories_parent_active" },
);
db.productcategories.createIndex(
  { sortOrder: 1, isActive: 1 },
  { name: "idx_categories_sort_active" },
);

// Inventory Logs indexes
db.inventorylogs.createIndex(
  { productId: 1, createdAt: -1 },
  { name: "idx_invlogs_product_created" },
);
db.inventorylogs.createIndex(
  { action: 1, createdAt: -1 },
  { name: "idx_invlogs_action_created" },
);
db.inventorylogs.createIndex({ orderId: 1 }, { name: "idx_invlogs_order" });
db.inventorylogs.createIndex(
  { createdAt: -1 },
  { name: "idx_invlogs_created_desc" },
);

// TTL index para limpieza automática (logs más antiguos de 90 días)
db.inventorylogs.createIndex(
  { createdAt: 1 },
  {
    expireAfterSeconds: 90 * 24 * 60 * 60, // 90 días
    name: "ttl_inventorylogs_cleanup",
  },
);

print("✅ Indexes created");

// Insertar categorías de productos
print("📦 Inserting product categories...");

const categories = [
  {
    name: "Electronics",
    slug: "electronics",
    description: "Electronic devices, gadgets, and accessories",
    subcategories: [
      "smartphones",
      "laptops",
      "tablets",
      "headphones",
      "cameras",
      "smart-watches",
    ],
    image: "/images/categories/electronics.jpg",
    bannerImages: [
      "/images/banners/electronics-1.jpg",
      "/images/banners/electronics-2.jpg",
    ],
    sortOrder: 1,
    isActive: true,
    isFeatured: true,
    displaySettings: {
      showOnHomepage: true,
      showInNavigation: true,
      allowFiltering: true,
      enableSearch: true,
    },
    seoData: {
      metaTitle: "Electronics - Latest Gadgets and Devices | Resilience Lab",
      metaDescription:
        "Shop the latest electronics including smartphones, laptops, tablets, and tech accessories. Free shipping on orders over $50.",
      keywords: [
        "electronics",
        "gadgets",
        "smartphones",
        "laptops",
        "tech accessories",
      ],
    },
    customData: {
      popularBrands: ["Apple", "Samsung", "Sony", "Microsoft"],
      priceRange: { min: 10, max: 2000 },
    },
  },
  {
    name: "Books",
    slug: "books",
    description: "Books across all genres and formats",
    subcategories: [
      "fiction",
      "non-fiction",
      "textbooks",
      "children",
      "romance",
      "mystery",
    ],
    image: "/images/categories/books.jpg",
    sortOrder: 2,
    isActive: true,
    isFeatured: true,
    displaySettings: {
      showOnHomepage: true,
      showInNavigation: true,
      allowFiltering: true,
      enableSearch: true,
    },
    seoData: {
      metaTitle: "Books - Fiction, Non-fiction, and More | Resilience Lab",
      metaDescription:
        "Discover thousands of books across all genres. Fiction, non-fiction, textbooks, and children's books.",
      keywords: ["books", "fiction", "non-fiction", "reading", "literature"],
    },
  },
  {
    name: "Home & Garden",
    slug: "home-garden",
    description: "Home improvement, furniture, and garden supplies",
    subcategories: [
      "furniture",
      "decor",
      "tools",
      "kitchen",
      "bathroom",
      "garden",
    ],
    image: "/images/categories/home-garden.jpg",
    sortOrder: 3,
    isActive: true,
    isFeatured: false,
    displaySettings: {
      showOnHomepage: false,
      showInNavigation: true,
      allowFiltering: true,
      enableSearch: true,
    },
  },
  {
    name: "Sports & Outdoors",
    slug: "sports-outdoors",
    description: "Sports equipment, fitness gear, and outdoor activities",
    subcategories: [
      "fitness",
      "camping",
      "sports-equipment",
      "outdoor-clothing",
      "cycling",
    ],
    image: "/images/categories/sports.jpg",
    sortOrder: 4,
    isActive: true,
    isFeatured: false,
    displaySettings: {
      showOnHomepage: false,
      showInNavigation: true,
      allowFiltering: true,
      enableSearch: true,
    },
  },
  {
    name: "Fashion",
    slug: "fashion",
    description: "Clothing, shoes, and fashion accessories",
    subcategories: [
      "mens-clothing",
      "womens-clothing",
      "shoes",
      "accessories",
      "jewelry",
    ],
    image: "/images/categories/fashion.jpg",
    sortOrder: 5,
    isActive: true,
    isFeatured: true,
    displaySettings: {
      showOnHomepage: true,
      showInNavigation: true,
      allowFiltering: true,
      enableSearch: true,
    },
  },
];

db.productcategories.insertMany(categories);
print(`✅ Inserted ${categories.length} categories`);

// Crear vistas agregadas para estadísticas
print("📈 Creating aggregation views...");

// Estadísticas de productos por categoría
db.createView("product_stats_by_category", "products", [
  {
    $group: {
      _id: "$category",
      totalProducts: { $sum: 1 },
      activeProducts: {
        $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] },
      },
      avgPrice: { $avg: "$price" },
      totalStock: { $sum: "$stockQuantity" },
      lowStockProducts: {
        $sum: {
          $cond: [{ $lte: ["$stockQuantity", "$minStockLevel"] }, 1, 0],
        },
      },
      avgRating: { $avg: "$rating.score" },
      featuredProducts: { $sum: { $cond: ["$flags.featured", 1, 0] } },
    },
  },
  {
    $addFields: {
      category: "$_id",
      activePercentage: {
        $multiply: [{ $divide: ["$activeProducts", "$totalProducts"] }, 100],
      },
    },
  },
  { $sort: { totalProducts: -1 } },
]);

// Top productos por rating
db.createView("top_rated_products", "products", [
  { $match: { status: "active", "rating.enabled": true } },
  { $sort: { "rating.score": -1, "rating.reviews": -1 } },
  { $limit: 50 },
  {
    $project: {
      sku: 1,
      name: 1,
      category: 1,
      brand: 1,
      price: 1,
      rating: 1,
      stockQuantity: 1,
      flags: 1,
    },
  },
]);

print("✅ Aggregation views created");

// Crear funciones de utilidad JavaScript para administración
print("🛠️  Creating utility functions...");

// Función para obtener estadísticas rápidas
db.system.js.save({
  _id: "getQuickStats",
  value: function () {
    return {
      products: {
        total: db.products.countDocuments(),
        active: db.products.countDocuments({ status: "active" }),
        lowStock: db.products.countDocuments({
          $expr: { $lte: ["$stockQuantity", "$minStockLevel"] },
        }),
        categories: db.products.distinct("category").length,
      },
      categories: {
        total: db.productcategories.countDocuments(),
        active: db.productcategories.countDocuments({ isActive: true }),
      },
      logs: {
        total: db.inventorylogs.countDocuments(),
        lastWeek: db.inventorylogs.countDocuments({
          createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        }),
      },
      lastUpdated: new Date(),
    };
  },
});

// Función para limpiar datos de prueba
db.system.js.save({
  _id: "cleanupTestData",
  value: function () {
    const result = {
      deletedProducts: db.products.deleteMany({
        $or: [
          { sku: { $regex: "^CHAOS-TEST-" } },
          { "customData.testProduct": true },
        ],
      }).deletedCount,
      deletedLogs: db.inventorylogs.deleteMany({
        "metadata.automated": true,
      }).deletedCount,
    };

    print("🧹 Test data cleanup completed:", JSON.stringify(result, null, 2));
    return result;
  },
});

print("✅ Utility functions created");

// Configurar el profiler para queries lentas (solo en desarrollo)
db.setProfilingLevel(1, { slowms: 1000 });
print("✅ Query profiler enabled for slow queries (>1000ms)");

print("✅ Part 1 Setup Complete - Collections, indexes, and categories ready!");
print("📄 Next: Run 02-load-sample-data.js to populate products and test data");
// infrastructure/mongo-init/02-load-sample-data.js
// Carga de datos de prueba: productos, logs de inventario y datos de chaos testing

print("🚀 MongoDB Setup - Part 2: Loading Sample Data");

// Cambiar a la base de datos del catálogo
db = db.getSiblingDB("catalog");

// Generar productos de prueba
print("🛍️  Generating test products...");

const brands = [
  "TechCorp",
  "BookWorld",
  "HomeMax",
  "SportsPro",
  "FashionHub",
  "QualityGoods",
  "PremiumBrand",
  "ValuePlus",
];
const adjectives = [
  "Premium",
  "Professional",
  "Deluxe",
  "Standard",
  "Basic",
  "Advanced",
  "Ultra",
  "Smart",
  "Eco",
  "Pro",
];

const productTypes = {
  electronics: [
    "Smartphone",
    "Laptop",
    "Tablet",
    "Headphones",
    "Camera",
    "Smart Watch",
    "Speaker",
    "Monitor",
    "Keyboard",
    "Mouse",
  ],
  books: [
    "Novel",
    "Textbook",
    "Cookbook",
    "Biography",
    "Manual",
    "Guide",
    "Dictionary",
    "Atlas",
    "Poetry",
    "Essay",
  ],
  "home-garden": [
    "Chair",
    "Table",
    "Lamp",
    "Rug",
    "Plant",
    "Tool Set",
    "Storage Box",
    "Mirror",
    "Vase",
    "Cushion",
  ],
  "sports-outdoors": [
    "Bike",
    "Tent",
    "Backpack",
    "Shoes",
    "Jacket",
    "Equipment Set",
    "Water Bottle",
    "Helmet",
    "Gloves",
    "Mat",
  ],
  fashion: [
    "Shirt",
    "Pants",
    "Dress",
    "Jacket",
    "Shoes",
    "Hat",
    "Belt",
    "Bag",
    "Watch",
    "Scarf",
  ],
};

const products = [];
const categoryKeys = Object.keys(productTypes);

for (let i = 1; i <= 500; i++) {
  const category =
    categoryKeys[Math.floor(Math.random() * categoryKeys.length)];
  const brand = brands[Math.floor(Math.random() * brands.length)];
  const adjective = adjectives[Math.floor(Math.random() * adjectives.length)];
  const productType =
    productTypes[category][
      Math.floor(Math.random() * productTypes[category].length)
    ];

  const basePrice = Math.floor(Math.random() * 500) + 10;
  const discountPrice = Math.random() < 0.3 ? Math.floor(basePrice * 0.8) : 0;
  const stockQuantity = Math.floor(Math.random() * 200) + 1;

  // Crear algunos productos con stock bajo para testing (primeros 10)
  const finalStockQuantity =
    i <= 10 ? Math.floor(Math.random() * 5) + 1 : stockQuantity;

  const product = {
    sku: `SKU-${category.toUpperCase().replace("-", "")}-${i.toString().padStart(4, "0")}`,
    name: `${adjective} ${productType}`,
    description: `High-quality ${productType.toLowerCase()} from ${brand}. Perfect for ${category.replace("-", " ")} enthusiasts. Features premium materials and excellent craftsmanship.`,
    category: category,
    subcategory:
      productTypes[category][
        Math.floor(Math.random() * productTypes[category].length)
      ].toLowerCase(),
    price: basePrice,
    discountPrice: discountPrice,
    stockQuantity: finalStockQuantity,
    reservedQuantity: 0,
    minStockLevel: Math.floor(Math.random() * 20) + 5,
    maxStockLevel: stockQuantity + Math.floor(Math.random() * 100) + 50,
    images: [
      `/images/products/${category}/${i}-1.jpg`,
      `/images/products/${category}/${i}-2.jpg`,
      `/images/products/${category}/${i}-3.jpg`,
    ],
    physicalAttributes: {
      weight: parseFloat((Math.random() * 10 + 0.1).toFixed(2)),
      dimensions: {
        length: parseFloat((Math.random() * 50 + 10).toFixed(1)),
        width: parseFloat((Math.random() * 50 + 10).toFixed(1)),
        height: parseFloat((Math.random() * 30 + 5).toFixed(1)),
      },
      unit: "kg",
    },
    attributes: [
      { name: "Brand", value: brand, type: "text" },
      {
        name: "Model Year",
        value: (2020 + Math.floor(Math.random() * 4)).toString(),
        type: "text",
      },
      {
        name: "Warranty",
        value: Math.floor(Math.random() * 3) + 1 + " years",
        type: "text",
      },
      {
        name: "Color",
        value: ["Black", "White", "Gray", "Blue", "Red"][
          Math.floor(Math.random() * 5)
        ],
        type: "color",
      },
    ],
    status: finalStockQuantity > 0 ? "active" : "out_of_stock",
    supplier: `${brand} Supplier Co.`,
    brand: brand,
    tags: [
      category,
      brand.toLowerCase(),
      productType.toLowerCase(),
      adjective.toLowerCase(),
    ],
    rating: {
      enabled: true,
      score: parseFloat((Math.random() * 2 + 3).toFixed(1)), // Entre 3.0 y 5.0
      reviews: Math.floor(Math.random() * 500),
    },
    flags: {
      featured: Math.random() < 0.1, // 10% featured
      trending: Math.random() < 0.15, // 15% trending
      newArrival: Math.random() < 0.2, // 20% new arrivals
      bestSeller: Math.random() < 0.05, // 5% best sellers
    },
    seoData: {
      metaTitle: `${adjective} ${productType} - ${brand} | Resilience Lab`,
      metaDescription: `Buy ${adjective} ${productType} from ${brand}. High quality ${category.replace("-", " ")} products with fast shipping.`,
      keywords: [
        productType.toLowerCase(),
        brand.toLowerCase(),
        category,
        adjective.toLowerCase(),
      ],
      slug: `${adjective.toLowerCase()}-${productType.toLowerCase()}-${brand.toLowerCase()}-${i}`.replace(
        /\s+/g,
        "-",
      ),
    },
    customData: {
      sourceSystem: "catalog-generator",
      importBatch: "initial-load",
      qualityScore: Math.floor(Math.random() * 40) + 60, // 60-100
    },
    createdAt: new Date(
      Date.now() - Math.floor(Math.random() * 365 * 24 * 60 * 60 * 1000),
    ), // Random date within last year
    updatedAt: new Date(),
  };

  products.push(product);
}

// Insertar productos en lotes para mejor performance
const batchSize = 100;
for (let i = 0; i < products.length; i += batchSize) {
  const batch = products.slice(i, i + batchSize);
  db.products.insertMany(batch);
  print(
    `📦 Inserted batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(products.length / batchSize)} (${batch.length} products)`,
  );
}

// Crear algunos productos específicos para chaos testing
print("🧪 Creating chaos testing products...");

const chaosProducts = [
  {
    sku: "CHAOS-TEST-001",
    name: "Chaos Test Product Alpha",
    description:
      "Special product designed for chaos engineering tests. This product simulates high-demand scenarios and is optimized for load testing with high stock levels.",
    category: "electronics",
    subcategory: "testing",
    price: 99.99,
    discountPrice: 0,
    stockQuantity: 1000, // High stock for load testing
    reservedQuantity: 0,
    minStockLevel: 10,
    maxStockLevel: 1500,
    images: ["/images/test/chaos-alpha.jpg"],
    physicalAttributes: {
      weight: 1.0,
      dimensions: { length: 20, width: 15, height: 5 },
      unit: "kg",
    },
    attributes: [
      { name: "Type", value: "Testing", type: "text" },
      { name: "Purpose", value: "Chaos Engineering", type: "text" },
      { name: "Load Capacity", value: "High", type: "text" },
    ],
    status: "active",
    supplier: "Chaos Test Supplier",
    brand: "ChaosTest",
    tags: ["chaos", "test", "electronics", "load-testing", "high-demand"],
    rating: { enabled: true, score: 4.5, reviews: 100 },
    flags: {
      featured: true,
      trending: true,
      newArrival: false,
      bestSeller: false,
    },
    seoData: {
      metaTitle: "Chaos Test Product Alpha - Load Testing Optimized",
      metaDescription:
        "High-performance product designed for chaos engineering and load testing scenarios",
      keywords: [
        "chaos",
        "test",
        "load-testing",
        "electronics",
        "high-performance",
      ],
      slug: "chaos-test-product-alpha",
    },
    customData: {
      testProduct: true,
      loadTestingOptimized: true,
      chaosScenarios: ["thundering-herd", "cache-storm", "load-test"],
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    sku: "CHAOS-TEST-002",
    name: "Low Stock Test Product",
    description:
      "Product with intentionally low stock for testing inventory management scenarios, stock alerts, and out-of-stock behavior.",
    category: "books",
    subcategory: "testing",
    price: 29.99,
    discountPrice: 24.99,
    stockQuantity: 3, // Intencionalmente bajo
    reservedQuantity: 0,
    minStockLevel: 5,
    maxStockLevel: 10,
    images: ["/images/test/low-stock.jpg"],
    physicalAttributes: {
      weight: 0.3,
      dimensions: { length: 20, width: 13, height: 2 },
      unit: "kg",
    },
    attributes: [
      { name: "Type", value: "Testing", type: "text" },
      { name: "Stock Level", value: "Low", type: "text" },
      { name: "Alert Trigger", value: "Enabled", type: "text" },
    ],
    status: "active",
    supplier: "Test Supplier",
    brand: "ChaosTest",
    tags: ["chaos", "test", "low-stock", "inventory", "alert-testing"],
    rating: { enabled: true, score: 4.0, reviews: 25 },
    flags: {
      featured: false,
      trending: false,
      newArrival: true,
      bestSeller: false,
    },
    seoData: {
      metaTitle: "Low Stock Test Product - Inventory Testing",
      metaDescription:
        "Product designed for testing low stock scenarios and inventory management",
      keywords: ["chaos", "test", "low-stock", "inventory", "management"],
      slug: "low-stock-test-product",
    },
    customData: {
      testProduct: true,
      inventoryTestingOptimized: true,
      chaosScenarios: ["inventory-stress", "stock-alerts"],
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    sku: "CHAOS-TEST-003",
    name: "Cache Invalidation Test Product",
    description:
      "Product designed to test cache invalidation patterns, SWR behavior, and cache rebuilding under load.",
    category: "fashion",
    subcategory: "testing",
    price: 149.99,
    discountPrice: 99.99,
    stockQuantity: 50,
    reservedQuantity: 0,
    minStockLevel: 5,
    maxStockLevel: 100,
    images: ["/images/test/cache-test.jpg"],
    physicalAttributes: {
      weight: 0.5,
      dimensions: { length: 30, width: 25, height: 3 },
      unit: "kg",
    },
    attributes: [
      { name: "Type", value: "Testing", type: "text" },
      { name: "Cache Optimized", value: "Yes", type: "text" },
      { name: "Invalidation Pattern", value: "Tag-based", type: "text" },
    ],
    status: "active",
    supplier: "Test Supplier",
    brand: "ChaosTest",
    tags: ["chaos", "test", "cache", "invalidation", "swr", "performance"],
    rating: { enabled: true, score: 3.8, reviews: 75 },
    flags: {
      featured: true,
      trending: false,
      newArrival: false,
      bestSeller: true,
    },
    seoData: {
      metaTitle: "Cache Invalidation Test Product - Performance Testing",
      metaDescription:
        "Product optimized for testing cache invalidation patterns and SWR behavior",
      keywords: ["chaos", "test", "cache", "invalidation", "performance"],
      slug: "cache-invalidation-test-product",
    },
    customData: {
      testProduct: true,
      cacheTestingOptimized: true,
      chaosScenarios: ["cache-storm", "swr-testing", "invalidation-patterns"],
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    sku: "CHAOS-TEST-004",
    name: "Circuit Breaker Test Product",
    description:
      "Product designed to trigger circuit breaker scenarios and test fallback mechanisms.",
    category: "sports-outdoors",
    subcategory: "testing",
    price: 199.99,
    discountPrice: 0,
    stockQuantity: 25,
    reservedQuantity: 0,
    minStockLevel: 3,
    maxStockLevel: 50,
    images: ["/images/test/circuit-breaker.jpg"],
    physicalAttributes: {
      weight: 2.5,
      dimensions: { length: 50, width: 30, height: 10 },
      unit: "kg",
    },
    attributes: [
      { name: "Type", value: "Testing", type: "text" },
      { name: "Failure Mode", value: "Configurable", type: "text" },
      { name: "Recovery Pattern", value: "Exponential", type: "text" },
    ],
    status: "active",
    supplier: "Test Supplier",
    brand: "ChaosTest",
    tags: ["chaos", "test", "circuit-breaker", "failover", "resilience"],
    rating: { enabled: true, score: 4.2, reviews: 42 },
    flags: {
      featured: false,
      trending: true,
      newArrival: true,
      bestSeller: false,
    },
    seoData: {
      metaTitle: "Circuit Breaker Test Product - Resilience Testing",
      metaDescription:
        "Product for testing circuit breaker patterns and failover mechanisms",
      keywords: ["chaos", "test", "circuit-breaker", "resilience", "failover"],
      slug: "circuit-breaker-test-product",
    },
    customData: {
      testProduct: true,
      circuitBreakerOptimized: true,
      chaosScenarios: [
        "cascading-failures",
        "circuit-breaker-testing",
        "failover-patterns",
      ],
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    sku: "CHAOS-TEST-005",
    name: "Network Partition Test Product",
    description:
      "Product designed to simulate network issues, timeouts, and connection failures.",
    category: "home-garden",
    subcategory: "testing",
    price: 79.99,
    discountPrice: 59.99,
    stockQuantity: 15,
    reservedQuantity: 0,
    minStockLevel: 2,
    maxStockLevel: 30,
    images: ["/images/test/network-test.jpg"],
    physicalAttributes: {
      weight: 1.2,
      dimensions: { length: 25, width: 20, height: 8 },
      unit: "kg",
    },
    attributes: [
      { name: "Type", value: "Testing", type: "text" },
      { name: "Network Simulation", value: "Enabled", type: "text" },
      { name: "Timeout Patterns", value: "Configurable", type: "text" },
    ],
    status: "active",
    supplier: "Test Supplier",
    brand: "ChaosTest",
    tags: ["chaos", "test", "network", "partition", "timeout", "latency"],
    rating: { enabled: true, score: 3.9, reviews: 33 },
    flags: {
      featured: false,
      trending: false,
      newArrival: true,
      bestSeller: false,
    },
    seoData: {
      metaTitle: "Network Partition Test Product - Network Testing",
      metaDescription:
        "Product for testing network partition scenarios and timeout handling",
      keywords: ["chaos", "test", "network", "partition", "timeout"],
      slug: "network-partition-test-product",
    },
    customData: {
      testProduct: true,
      networkTestingOptimized: true,
      chaosScenarios: [
        "network-partition",
        "timeout-testing",
        "latency-simulation",
      ],
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

db.products.insertMany(chaosProducts);
print(`✅ Inserted ${chaosProducts.length} chaos testing products`);

// Función para simular logs de inventario
function generateInventoryLogs() {
  print("📊 Generating inventory logs...");

  const actions = ["reservation", "release", "sale", "restock", "adjustment"];
  const logs = [];

  // Obtener algunos product IDs para los logs
  const sampleProducts = db.products
    .find({}, { _id: 1, sku: 1 })
    .limit(100)
    .toArray();

  for (let i = 0; i < 500; i++) {
    const product =
      sampleProducts[Math.floor(Math.random() * sampleProducts.length)];
    const action = actions[Math.floor(Math.random() * actions.length)];
    const quantity = Math.floor(Math.random() * 10) + 1;
    const previousStock = Math.floor(Math.random() * 100) + 10;
    const adjustment =
      action === "restock" || action === "adjustment" ? quantity : -quantity;
    const newStock = Math.max(0, previousStock + adjustment);

    logs.push({
      productId: product._id.toString(),
      action: action,
      quantity: quantity,
      previousStock: previousStock,
      newStock: newStock,
      previousReserved: Math.floor(Math.random() * 5),
      newReserved: Math.floor(Math.random() * 5),
      orderId:
        action === "reservation" || action === "release" || action === "sale"
          ? `order-${Math.floor(Math.random() * 1000)}`
          : null,
      userId: `user-${Math.floor(Math.random() * 50)}`,
      reason: `Automated ${action} for testing`,
      reference: `REF-${Date.now()}-${i}`,
      auditInfo: {
        source: "automated",
        ipAddress: `192.168.1.${Math.floor(Math.random() * 255)}`,
        userAgent: "MongoDB Init Script",
        correlationId: `corr-${Date.now()}-${i}`,
      },
      metadata: {
        automated: true,
        batch: "initial_data",
        productSku: product.sku,
      },
      createdAt: new Date(
        Date.now() - Math.floor(Math.random() * 30 * 24 * 60 * 60 * 1000),
      ), // Last 30 days
    });
  }

  // Insertar logs en lotes
  const logBatchSize = 50;
  for (let i = 0; i < logs.length; i += logBatchSize) {
    const batch = logs.slice(i, i + logBatchSize);
    db.inventorylogs.insertMany(batch);
  }

  print(`✅ Generated ${logs.length} inventory log entries`);
}

generateInventoryLogs();

// Mostrar estadísticas finales
print("\n📊 === Data Loading Complete ===");

const finalStats = {
  products: db.products.countDocuments(),
  chaosProducts: db.products.countDocuments({
    sku: { $regex: "^CHAOS-TEST-" },
  }),
  categories: db.productcategories.countDocuments(),
  inventoryLogs: db.inventorylogs.countDocuments(),
  indexes:
    db.products.getIndexes().length +
    db.productcategories.getIndexes().length +
    db.inventorylogs.getIndexes().length,
  collections: db.listCollectionNames().length,
};

print("Final Statistics:");
print(`  📦 Total Products: ${finalStats.products}`);
print(`  🧪 Chaos Test Products: ${finalStats.chaosProducts}`);
print(`  📋 Categories: ${finalStats.categories}`);
print(`  📊 Inventory Logs: ${finalStats.inventoryLogs}`);
print(`  🔍 Total Indexes: ${finalStats.indexes}`);
print(`  🗂️  Collections: ${finalStats.collections}`);

// Mostrar distribución por categorías
print("\n📈 Product Distribution by Category:");
db.products
  .aggregate([
    { $group: { _id: "$category", count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ])
  .forEach(function (doc) {
    print(`  ${doc._id}: ${doc.count} products`);
  });

// Mostrar productos con stock bajo
print("\n⚠️  Low Stock Alert:");
const lowStockCount = db.products.countDocuments({
  $expr: { $lte: ["$stockQuantity", "$minStockLevel"] },
  status: "active",
});
print(`  ${lowStockCount} products are below minimum stock level`);

if (lowStockCount > 0) {
  print("  Low stock products:");
  db.products
    .find(
      {
        $expr: { $lte: ["$stockQuantity", "$minStockLevel"] },
        status: "active",
      },
      {
        sku: 1,
        name: 1,
        stockQuantity: 1,
        minStockLevel: 1,
      },
    )
    .limit(5)
    .forEach(function (product) {
      print(
        `    • ${product.sku}: ${product.stockQuantity}/${product.minStockLevel} - ${product.name}`,
      );
    });
}

print("\n🎯 Chaos Testing Products Available:");
db.products
  .find(
    {
      sku: { $regex: "^CHAOS-TEST-" },
    },
    {
      sku: 1,
      name: 1,
      stockQuantity: 1,
      price: 1,
      "customData.chaosScenarios": 1,
    },
  )
  .forEach(function (product) {
    const scenarios =
      product.customData?.chaosScenarios?.join(", ") || "general";
    print(`  • ${product.sku}: ${product.name} ($${product.price})`);
    print(`    Stock: ${product.stockQuantity} | Scenarios: ${scenarios}`);
  });

print("\n✅ Sample data loading completed successfully!");
print(
  "🔥 Database is fully ready for chaos engineering and resilience testing!",
);

print("\n🛠️  Available Utility Commands:");
print('  db.eval("getQuickStats()") - Get quick database statistics');
print('  db.eval("cleanupTestData()") - Clean all test data');
print("  db.products.find({sku: /CHAOS-TEST/}) - Find chaos test products");
print("  db.product_stats_by_category.find() - View category statistics");
print("  db.top_rated_products.find() - View top rated products");

print("\n🎉 Happy Chaos Testing! 🧪💥");
